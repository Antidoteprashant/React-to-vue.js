import * as parser from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import generate from '@babel/generator';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface ComponentData {
  name: string;
  imports: Set<string>;          // Vue imports needed (ref, computed, etc.)
  props: PropInfo[];
  refs: RefInfo[];               // from useState
  computeds: ComputedInfo[];     // from useMemo
  methods: MethodInfo[];         // regular functions
  lifecycle: LifecycleInfo[];    // from useEffect
  watchers: WatcherInfo[];       // from useEffect with deps
  template: string;
  styles: string[];
  emits: string[];
  injectKeys: string[];          // from useContext
  customHooks: string[];         // unrecognized hooks (kept as comments)
}

interface PropInfo  { name: string; type: string; required: boolean; defaultVal?: string }
interface RefInfo   { name: string; setter: string; initialValue: string }
interface ComputedInfo { name: string; body: string }
interface MethodInfo   { name: string; code: string; isAsync: boolean }
interface LifecycleInfo { hook: 'onMounted' | 'onUnmounted' | 'onUpdated'; body: string }
interface WatcherInfo  { sources: string[]; body: string; immediate: boolean }

// ─────────────────────────────────────────────
// Main entry
// ─────────────────────────────────────────────

export async function convertReactToVue(reactCode: string): Promise<string> {
  let ast: t.File;

  try {
    ast = parser.parse(reactCode, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy'],
      errorRecovery: true,
    });
  } catch (err: any) {
    throw new Error(`Could not parse React code: ${err.message}`);
  }

  const comp: ComponentData = {
    name: 'ConvertedComponent',
    imports: new Set(),
    props: [],
    refs: [],
    computeds: [],
    methods: [],
    lifecycle: [],
    watchers: [],
    template: '',
    styles: [],
    emits: [],
    injectKeys: [],
    customHooks: [],
  };

  // ── Pass 1: extract component name ──────────
  traverse(ast, {
    ExportDefaultDeclaration(path) {
      const decl = path.node.declaration;
      if (t.isFunctionDeclaration(decl) && decl.id) {
        comp.name = decl.id.name;
      } else if (t.isIdentifier(decl)) {
        comp.name = decl.name;
      }
    },
    VariableDeclarator(path) {
      if (
        t.isIdentifier(path.node.id) &&
        (t.isArrowFunctionExpression(path.node.init) || t.isFunctionExpression(path.node.init))
      ) {
        const name = path.node.id.name;
        if (/^[A-Z]/.test(name)) comp.name = name;
      }
    },
  });

  // ── Pass 2: extract hooks and JSX ───────────
  traverse(ast, {
    CallExpression(path) {
      const callee = path.node.callee;
      const callName = t.isIdentifier(callee)
        ? callee.name
        : t.isMemberExpression(callee) && t.isIdentifier(callee.property)
          ? callee.property.name
          : '';

      switch (callName) {
        case 'useState':       extractUseState(path, comp);    break;
        case 'useMemo':
        case 'useCallback':    extractUseMemo(path, comp);     break;
        case 'useEffect':      extractUseEffect(path, comp);   break;
        case 'useRef':         extractUseRef(path, comp);      break;
        case 'useContext':     extractUseContext(path, comp);  break;
        default:
          if (callName.startsWith('use') && callName.length > 3) {
            comp.customHooks.push(`// TODO: custom hook "${callName}" — review manually`);
          }
      }
    },

    // Extract props from function parameters AND collect methods
    FunctionDeclaration(path) {
      const funcName = path.node.id?.name ?? '';
      if (funcName && /^[A-Z]/.test(funcName)) {
        // It's a component — extract its props
        extractProps(path.node.params, comp);
      } else if (funcName && funcName !== 'default') {
        // It's a helper/method function
        comp.methods.push({
          name: funcName,
          code: generate(path.node as t.Node).code,
          isAsync: path.node.async,
        });
      }
    },
    ArrowFunctionExpression(path) {
      const parent = path.parent;
      if (t.isVariableDeclarator(parent) && t.isIdentifier(parent.id) && /^[A-Z]/.test(parent.id.name)) {
        extractProps(path.node.params, comp);
      }
    },

    // Extract JSX return → template
    ReturnStatement(path) {
      const arg = path.node.argument;
      if (arg && (t.isJSXElement(arg) || t.isJSXFragment(arg))) {
        if (!comp.template) {
          comp.template = jsxToTemplate(arg, comp);
        }
      }
    },
  });

  return generateSFC(comp);
}

// ─────────────────────────────────────────────
// Hook extractors
// ─────────────────────────────────────────────

function extractUseState(path: any, comp: ComponentData) {
  const parent = path.parentPath?.node;
  if (!t.isVariableDeclarator(parent)) return;

  const init = path.node.arguments[0];
  const initialValue = init ? safeGenerate(init) : 'null';

  if (t.isArrayPattern(parent.id)) {
    const [stateName, setterName] = parent.id.elements;
    if (t.isIdentifier(stateName)) {
      comp.imports.add('ref');
      comp.refs.push({
        name: stateName.name,
        setter: t.isIdentifier(setterName) ? setterName.name : `set${capitalize(stateName.name)}`,
        initialValue,
      });
    }
  }
}

function extractUseMemo(path: any, comp: ComponentData) {
  const parent = path.parentPath?.node;
  if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id)) return;

  const fn = path.node.arguments[0];
  if (!fn) return;

  let body = '';
  if (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn)) {
    body = safeGenerate(fn.body);
    if (t.isBlockStatement(fn.body)) {
      // extract the return value from the block
      const ret = fn.body.body.find(s => t.isReturnStatement(s)) as t.ReturnStatement | undefined;
      body = ret?.argument ? safeGenerate(ret.argument) : body;
    }
  }

  comp.imports.add('computed');
  comp.computeds.push({ name: parent.id.name, body });
}

function extractUseEffect(path: any, comp: ComponentData) {
  const args = path.node.arguments;
  const fn = args[0];
  const deps = args[1];

  if (!fn) return;

  const body = extractFunctionBody(fn);
  const cleanupBody = extractCleanup(fn);

  const hasNoDeps = !deps;
  const hasEmptyDeps = t.isArrayExpression(deps) && deps.elements.length === 0;
  const hasDeps = t.isArrayExpression(deps) && deps.elements.length > 0;

  if (hasEmptyDeps) {
    // Runs once on mount
    comp.imports.add('onMounted');
    comp.lifecycle.push({ hook: 'onMounted', body });
    if (cleanupBody) {
      comp.imports.add('onUnmounted');
      comp.lifecycle.push({ hook: 'onUnmounted', body: cleanupBody });
    }
  } else if (hasNoDeps) {
    // Runs after every render
    comp.imports.add('onUpdated');
    comp.lifecycle.push({ hook: 'onUpdated', body });
  } else if (hasDeps) {
    // Watcher
    const sources = (deps as t.ArrayExpression).elements
      .filter(e => t.isIdentifier(e))
      .map(e => (e as t.Identifier).name);
    comp.imports.add('watch');
    comp.watchers.push({ sources, body, immediate: false });
  }
}

function extractUseRef(path: any, comp: ComponentData) {
  const parent = path.parentPath?.node;
  if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id)) return;
  comp.imports.add('ref');
  comp.refs.push({ name: parent.id.name, setter: '', initialValue: 'null' });
}

function extractUseContext(path: any, comp: ComponentData) {
  const parent = path.parentPath?.node;
  if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id)) return;
  const ctxArg = path.node.arguments[0];
  comp.imports.add('inject');
  comp.injectKeys.push(`const ${parent.id.name} = inject('${ctxArg ? safeGenerate(ctxArg) : 'contextKey'}');`);
}

function extractProps(params: any[], comp: ComponentData) {
  if (!params.length) return;
  const first = params[0];

  if (t.isObjectPattern(first)) {
    first.properties.forEach((prop: any) => {
      if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
        const name = prop.key.name;
        const hasDefault = prop.value && !t.isIdentifier(prop.value);
        comp.props.push({
          name,
          type: 'unknown',
          required: !hasDefault,
          defaultVal: hasDefault ? safeGenerate(prop.value) : undefined,
        });
      }
      if (t.isRestElement(prop) && t.isIdentifier(prop.argument)) {
        comp.props.push({ name: prop.argument.name, type: 'Record<string, unknown>', required: false });
      }
    });
  } else if (t.isIdentifier(first)) {
    // props object, will be accessed as props.xxx
    comp.props.push({ name: '/** all props **/', type: 'Record<string, unknown>', required: false });
  }
}

// ─────────────────────────────────────────────
// JSX → Vue template transformer
// ─────────────────────────────────────────────

function jsxToTemplate(node: t.JSXElement | t.JSXFragment, comp: ComponentData): string {
  return transformJSXNode(node, comp);
}

function transformJSXNode(node: t.Node, comp: ComponentData): string {
  if (t.isJSXElement(node)) {
    const openTag = node.openingElement;
    const tagName = getJSXTagName(openTag.name);

    // React.Fragment / <>
    if (tagName === 'React.Fragment' || tagName === 'Fragment') {
      const children = node.children.map(c => transformJSXNode(c, comp)).join('');
      return `<template>${children}</template>`;
    }

    const attrs = openTag.attributes.map(a => transformJSXAttr(a, comp)).join(' ');
    const children = node.children.map(c => transformJSXNode(c, comp)).join('');
    const isVoid = ['img', 'input', 'br', 'hr', 'meta', 'link'].includes(tagName);

    if (node.openingElement.selfClosing || isVoid) {
      return `<${tagName}${attrs ? ' ' + attrs : ''} />`;
    }
    return `<${tagName}${attrs ? ' ' + attrs : ''}>${children}</${tagName}>`;

  } else if (t.isJSXFragment(node)) {
    const children = node.children.map(c => transformJSXNode(c, comp)).join('');
    return `<template>${children}</template>`;

  } else if (t.isJSXText(node)) {
    return node.value.replace(/\n\s+/g, '\n').trim() ? node.value : '';

  } else if (t.isJSXExpressionContainer(node)) {
    if (t.isJSXEmptyExpression(node.expression)) return '';
    const expr = safeGenerate(node.expression);
    // Conditional rendering
    if (t.isConditionalExpression(node.expression)) {
      // {condition ? <A> : <B>} — complex, use v-if inline trick
      return `{{ ${expr} }}`;
    }
    return `{{ ${expr} }}`;

  } else if (t.isJSXSpreadChild(node)) {
    return `<!-- spread child: ${safeGenerate(node.expression)} -->`;
  }

  return '';
}

function transformJSXAttr(attr: t.JSXAttribute | t.JSXSpreadAttribute, _comp: ComponentData): string {
  if (t.isJSXSpreadAttribute(attr)) {
    return `v-bind="${safeGenerate(attr.argument)}"`;
  }

  const name = t.isJSXIdentifier(attr.name) ? attr.name.name
    : t.isJSXNamespacedName(attr.name) ? `${attr.name.namespace.name}:${attr.name.name.name}`
    : '';

  if (attr.value === null) return name; // boolean attr

  // Map React attrs → Vue attrs
  return mapAttrName(name, attr.value);
}

function mapAttrName(name: string, value: t.JSXAttribute['value']): string {
  // Get raw expression string
  const getExpr = () => {
    if (t.isStringLiteral(value)) return `"${value.value}"`;
    if (t.isJSXExpressionContainer(value)) return safeGenerate(value.expression as t.Node);
    return '""';
  };

  const isExpression = t.isJSXExpressionContainer(value);
  const rawVal = isExpression ? (value as t.JSXExpressionContainer).expression : value;
  const exprStr = isExpression ? safeGenerate(rawVal as t.Node) : (t.isStringLiteral(value) ? value.value : '');

  switch (name) {
    case 'className':    return isExpression ? `:class="${exprStr}"` : `class="${exprStr}"`;
    case 'htmlFor':      return `for="${exprStr}"`;
    case 'onClick':      return `@click="${exprStr}"`;
    case 'onChange':     return `@change="${exprStr}"`;
    case 'onInput':      return `@input="${exprStr}"`;
    case 'onSubmit':     return `@submit.prevent="${exprStr}"`;
    case 'onKeyDown':    return `@keydown="${exprStr}"`;
    case 'onKeyUp':      return `@keyup="${exprStr}"`;
    case 'onKeyPress':   return `@keypress="${exprStr}"`;
    case 'onFocus':      return `@focus="${exprStr}"`;
    case 'onBlur':       return `@blur="${exprStr}"`;
    case 'onMouseEnter': return `@mouseenter="${exprStr}"`;
    case 'onMouseLeave': return `@mouseleave="${exprStr}"`;
    case 'style':        return isExpression ? `:style="${exprStr}"` : `style="${exprStr}"`;
    case 'ref':          return `ref="${exprStr}"`;
    case 'key':          return `:key="${exprStr}"`;
    case 'defaultValue': return `:value="${exprStr}"`;  // controlled → v-model?
    case 'value':
      // Check for onChange sibling for v-model detection (heuristic)
      return isExpression ? `:value="${exprStr}"` : `value="${exprStr}"`;
    default:
      if (name.startsWith('on') && name.length > 2) {
        const event = name[2].toLowerCase() + name.slice(3);
        return `@${event}="${exprStr}"`;
      }
      if (isExpression) return `:${name}="${exprStr}"`;
      return getExpr() === '""' ? name : `${name}=${getExpr()}`;
  }
}

function getJSXTagName(name: t.JSXOpeningElement['name']): string {
  if (t.isJSXIdentifier(name)) return name.name;
  if (t.isJSXMemberExpression(name)) {
    return `${getJSXTagName(name.object)}.${name.property.name}`;
  }
  return 'div';
}

// ─────────────────────────────────────────────
// SFC Generator
// ─────────────────────────────────────────────

function generateSFC(comp: ComponentData): string {
  const config = { useTypeScript: true }; // could be from vscode config

  const vueImports = Array.from(comp.imports).join(', ');
  const importLine = vueImports ? `import { ${vueImports} } from 'vue';` : '';

  // Props
  const propsBlock = comp.props.length
    ? `\nconst props = defineProps<{\n${comp.props.map(p =>
        `  ${p.name}${p.required ? '' : '?'}: ${p.type};`
      ).join('\n')}\n}>();\n`
    : '';

  // Emits
  const emitsBlock = comp.emits.length
    ? `\nconst emit = defineEmits(['${comp.emits.join("', '")}']);\n`
    : '';

  // Inject (useContext)
  const injectBlock = comp.injectKeys.length
    ? '\n' + comp.injectKeys.join('\n') + '\n'
    : '';

  // Refs (useState)
  const refsBlock = comp.refs.length
    ? '\n' + comp.refs.map(r =>
        r.setter
          ? `const ${r.name} = ref(${r.initialValue}); // was: const [${r.name}, ${r.setter}] = useState(...)`
          : `const ${r.name} = ref(${r.initialValue});`
      ).join('\n') + '\n'
    : '';

  // Computeds
  const computedBlock = comp.computeds.length
    ? '\n' + comp.computeds.map(c => `const ${c.name} = computed(() => ${c.body});`).join('\n') + '\n'
    : '';

  // Lifecycle hooks
  const lifecycleBlock = comp.lifecycle.length
    ? '\n' + comp.lifecycle.map(l => `${l.hook}(() => {\n  ${l.body}\n});`).join('\n\n') + '\n'
    : '';

  // Watchers
  const watcherBlock = comp.watchers.length
    ? '\n' + comp.watchers.map(w => {
        const src = w.sources.length === 1 ? w.sources[0] : `[${w.sources.join(', ')}]`;
        return `watch(${src}, () => {\n  ${w.body}\n}${w.immediate ? ', { immediate: true }' : ''});`;
      }).join('\n\n') + '\n'
    : '';

  // Methods
  const methodsBlock = comp.methods.length
    ? '\n' + comp.methods.map(m => m.code).join('\n\n') + '\n'
    : '';

  // Custom hooks comments
  const customHooksBlock = comp.customHooks.length
    ? '\n' + comp.customHooks.join('\n') + '\n'
    : '';

  const template = comp.template || '<div>\n  <!-- TODO: Add template content -->\n</div>';

  return `<!-- Converted from React to Vue 3 by React-to-Vue Converter -->
<!-- Component: ${comp.name} -->

<template>
  ${template}
</template>

<script setup lang="${config.useTypeScript ? 'ts' : 'js'}">
${importLine}
${propsBlock}${emitsBlock}${injectBlock}${refsBlock}${computedBlock}${lifecycleBlock}${watcherBlock}${methodsBlock}${customHooksBlock}
</script>

<style scoped>
/* Styles for ${comp.name} */
/* TODO: Move inline styles here */
</style>
`;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function safeGenerate(node: t.Node | null | undefined): string {
  if (!node) return '';
  try {
    return generate(node, { compact: false, comments: false }).code;
  } catch {
    return '/* unparseable */';
  }
}

function extractFunctionBody(fn: t.Node): string {
  if ((t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn))) {
    if (t.isBlockStatement(fn.body)) {
      // Filter out the return of cleanup function
      const stmts = fn.body.body.filter(s => !t.isReturnStatement(s));
      return stmts.map(s => safeGenerate(s)).join('\n  ');
    }
    return safeGenerate(fn.body);
  }
  return '// TODO: extract effect body';
}

function extractCleanup(fn: t.Node): string | null {
  if (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn)) {
    if (t.isBlockStatement(fn.body)) {
      const ret = fn.body.body.find(s => t.isReturnStatement(s)) as t.ReturnStatement | undefined;
      if (ret?.argument && (t.isArrowFunctionExpression(ret.argument) || t.isFunctionExpression(ret.argument))) {
        return extractFunctionBody(ret.argument);
      }
    }
  }
  return null;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
