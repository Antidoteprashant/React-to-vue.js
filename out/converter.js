"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.convertReactToVue = convertReactToVue;
const parser = __importStar(require("@babel/parser"));
const traverse_1 = __importDefault(require("@babel/traverse"));
const t = __importStar(require("@babel/types"));
const generator_1 = __importDefault(require("@babel/generator"));
// ─────────────────────────────────────────────
// Main entry
// ─────────────────────────────────────────────
async function convertReactToVue(reactCode) {
    let ast;
    try {
        ast = parser.parse(reactCode, {
            sourceType: 'module',
            plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy'],
            errorRecovery: true,
        });
    }
    catch (err) {
        throw new Error(`Could not parse React code: ${err.message}`);
    }
    const comp = {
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
    (0, traverse_1.default)(ast, {
        ExportDefaultDeclaration(path) {
            const decl = path.node.declaration;
            if (t.isFunctionDeclaration(decl) && decl.id) {
                comp.name = decl.id.name;
            }
            else if (t.isIdentifier(decl)) {
                comp.name = decl.name;
            }
        },
        VariableDeclarator(path) {
            if (t.isIdentifier(path.node.id) &&
                (t.isArrowFunctionExpression(path.node.init) || t.isFunctionExpression(path.node.init))) {
                const name = path.node.id.name;
                if (/^[A-Z]/.test(name))
                    comp.name = name;
            }
        },
    });
    // ── Pass 2: extract hooks and JSX ───────────
    (0, traverse_1.default)(ast, {
        CallExpression(path) {
            const callee = path.node.callee;
            const callName = t.isIdentifier(callee)
                ? callee.name
                : t.isMemberExpression(callee) && t.isIdentifier(callee.property)
                    ? callee.property.name
                    : '';
            switch (callName) {
                case 'useState':
                    extractUseState(path, comp);
                    break;
                case 'useMemo':
                case 'useCallback':
                    extractUseMemo(path, comp);
                    break;
                case 'useEffect':
                    extractUseEffect(path, comp);
                    break;
                case 'useRef':
                    extractUseRef(path, comp);
                    break;
                case 'useContext':
                    extractUseContext(path, comp);
                    break;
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
            }
            else if (funcName && funcName !== 'default') {
                // It's a helper/method function
                comp.methods.push({
                    name: funcName,
                    code: (0, generator_1.default)(path.node).code,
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
function extractUseState(path, comp) {
    const parent = path.parentPath?.node;
    if (!t.isVariableDeclarator(parent))
        return;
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
function extractUseMemo(path, comp) {
    const parent = path.parentPath?.node;
    if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id))
        return;
    const fn = path.node.arguments[0];
    if (!fn)
        return;
    let body = '';
    if (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn)) {
        body = safeGenerate(fn.body);
        if (t.isBlockStatement(fn.body)) {
            // extract the return value from the block
            const ret = fn.body.body.find(s => t.isReturnStatement(s));
            body = ret?.argument ? safeGenerate(ret.argument) : body;
        }
    }
    comp.imports.add('computed');
    comp.computeds.push({ name: parent.id.name, body });
}
function extractUseEffect(path, comp) {
    const args = path.node.arguments;
    const fn = args[0];
    const deps = args[1];
    if (!fn)
        return;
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
    }
    else if (hasNoDeps) {
        // Runs after every render
        comp.imports.add('onUpdated');
        comp.lifecycle.push({ hook: 'onUpdated', body });
    }
    else if (hasDeps) {
        // Watcher
        const sources = deps.elements
            .filter(e => t.isIdentifier(e))
            .map(e => e.name);
        comp.imports.add('watch');
        comp.watchers.push({ sources, body, immediate: false });
    }
}
function extractUseRef(path, comp) {
    const parent = path.parentPath?.node;
    if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id))
        return;
    comp.imports.add('ref');
    comp.refs.push({ name: parent.id.name, setter: '', initialValue: 'null' });
}
function extractUseContext(path, comp) {
    const parent = path.parentPath?.node;
    if (!t.isVariableDeclarator(parent) || !t.isIdentifier(parent.id))
        return;
    const ctxArg = path.node.arguments[0];
    comp.imports.add('inject');
    comp.injectKeys.push(`const ${parent.id.name} = inject('${ctxArg ? safeGenerate(ctxArg) : 'contextKey'}');`);
}
function extractProps(params, comp) {
    if (!params.length)
        return;
    const first = params[0];
    if (t.isObjectPattern(first)) {
        first.properties.forEach((prop) => {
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
    }
    else if (t.isIdentifier(first)) {
        // props object, will be accessed as props.xxx
        comp.props.push({ name: '/** all props **/', type: 'Record<string, unknown>', required: false });
    }
}
// ─────────────────────────────────────────────
// JSX → Vue template transformer
// ─────────────────────────────────────────────
function jsxToTemplate(node, comp) {
    return transformJSXNode(node, comp);
}
function transformJSXNode(node, comp) {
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
    }
    else if (t.isJSXFragment(node)) {
        const children = node.children.map(c => transformJSXNode(c, comp)).join('');
        return `<template>${children}</template>`;
    }
    else if (t.isJSXText(node)) {
        return node.value.replace(/\n\s+/g, '\n').trim() ? node.value : '';
    }
    else if (t.isJSXExpressionContainer(node)) {
        if (t.isJSXEmptyExpression(node.expression))
            return '';
        const expr = safeGenerate(node.expression);
        // Conditional rendering
        if (t.isConditionalExpression(node.expression)) {
            // {condition ? <A> : <B>} — complex, use v-if inline trick
            return `{{ ${expr} }}`;
        }
        return `{{ ${expr} }}`;
    }
    else if (t.isJSXSpreadChild(node)) {
        return `<!-- spread child: ${safeGenerate(node.expression)} -->`;
    }
    return '';
}
function transformJSXAttr(attr, _comp) {
    if (t.isJSXSpreadAttribute(attr)) {
        return `v-bind="${safeGenerate(attr.argument)}"`;
    }
    const name = t.isJSXIdentifier(attr.name) ? attr.name.name
        : t.isJSXNamespacedName(attr.name) ? `${attr.name.namespace.name}:${attr.name.name.name}`
            : '';
    if (attr.value === null)
        return name; // boolean attr
    // Map React attrs → Vue attrs
    return mapAttrName(name, attr.value);
}
function mapAttrName(name, value) {
    // Get raw expression string
    const getExpr = () => {
        if (t.isStringLiteral(value))
            return `"${value.value}"`;
        if (t.isJSXExpressionContainer(value))
            return safeGenerate(value.expression);
        return '""';
    };
    const isExpression = t.isJSXExpressionContainer(value);
    const rawVal = isExpression ? value.expression : value;
    const exprStr = isExpression ? safeGenerate(rawVal) : (t.isStringLiteral(value) ? value.value : '');
    switch (name) {
        case 'className': return isExpression ? `:class="${exprStr}"` : `class="${exprStr}"`;
        case 'htmlFor': return `for="${exprStr}"`;
        case 'onClick': return `@click="${exprStr}"`;
        case 'onChange': return `@change="${exprStr}"`;
        case 'onInput': return `@input="${exprStr}"`;
        case 'onSubmit': return `@submit.prevent="${exprStr}"`;
        case 'onKeyDown': return `@keydown="${exprStr}"`;
        case 'onKeyUp': return `@keyup="${exprStr}"`;
        case 'onKeyPress': return `@keypress="${exprStr}"`;
        case 'onFocus': return `@focus="${exprStr}"`;
        case 'onBlur': return `@blur="${exprStr}"`;
        case 'onMouseEnter': return `@mouseenter="${exprStr}"`;
        case 'onMouseLeave': return `@mouseleave="${exprStr}"`;
        case 'style': return isExpression ? `:style="${exprStr}"` : `style="${exprStr}"`;
        case 'ref': return `ref="${exprStr}"`;
        case 'key': return `:key="${exprStr}"`;
        case 'defaultValue': return `:value="${exprStr}"`; // controlled → v-model?
        case 'value':
            // Check for onChange sibling for v-model detection (heuristic)
            return isExpression ? `:value="${exprStr}"` : `value="${exprStr}"`;
        default:
            if (name.startsWith('on') && name.length > 2) {
                const event = name[2].toLowerCase() + name.slice(3);
                return `@${event}="${exprStr}"`;
            }
            if (isExpression)
                return `:${name}="${exprStr}"`;
            return getExpr() === '""' ? name : `${name}=${getExpr()}`;
    }
}
function getJSXTagName(name) {
    if (t.isJSXIdentifier(name))
        return name.name;
    if (t.isJSXMemberExpression(name)) {
        return `${getJSXTagName(name.object)}.${name.property.name}`;
    }
    return 'div';
}
// ─────────────────────────────────────────────
// SFC Generator
// ─────────────────────────────────────────────
function generateSFC(comp) {
    const config = { useTypeScript: true }; // could be from vscode config
    const vueImports = Array.from(comp.imports).join(', ');
    const importLine = vueImports ? `import { ${vueImports} } from 'vue';` : '';
    // Props
    const propsBlock = comp.props.length
        ? `\nconst props = defineProps<{\n${comp.props.map(p => `  ${p.name}${p.required ? '' : '?'}: ${p.type};`).join('\n')}\n}>();\n`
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
        ? '\n' + comp.refs.map(r => r.setter
            ? `const ${r.name} = ref(${r.initialValue}); // was: const [${r.name}, ${r.setter}] = useState(...)`
            : `const ${r.name} = ref(${r.initialValue});`).join('\n') + '\n'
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
function safeGenerate(node) {
    if (!node)
        return '';
    try {
        return (0, generator_1.default)(node, { compact: false, comments: false }).code;
    }
    catch {
        return '/* unparseable */';
    }
}
function extractFunctionBody(fn) {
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
function extractCleanup(fn) {
    if (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn)) {
        if (t.isBlockStatement(fn.body)) {
            const ret = fn.body.body.find(s => t.isReturnStatement(s));
            if (ret?.argument && (t.isArrowFunctionExpression(ret.argument) || t.isFunctionExpression(ret.argument))) {
                return extractFunctionBody(ret.argument);
            }
        }
    }
    return null;
}
function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
//# sourceMappingURL=converter.js.map