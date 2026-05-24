# ⚡ React to Vue Converter

> A VS Code extension that automatically converts React JSX/TSX components into Vue 3 Single File Components (SFCs) using the Composition API — powered by a full AST (Abstract Syntax Tree) parser, not regex.

---

## ✨ Features

- 🔄 **Convert the current file** — open any `.jsx` / `.tsx` and convert it instantly
- 🖱️ **Convert selected code** — highlight a snippet and convert just that block
- 📁 **Batch convert workspace** — convert all React files in your project at once
- 🧠 **AST-based conversion** — understands your code structure, not just text patterns
- 📋 **Copy to clipboard** — copy the result with one click after conversion
- 🎯 **Vue 3 `<script setup>`** — outputs modern Composition API syntax
- 🟦 **TypeScript support** — generates typed output with `lang="ts"`

---

## 📦 Conversion Map

| React | Vue 3 (Composition API) |
|-------|------------------------|
| `useState(val)` | `const x = ref(val)` |
| `useEffect(() => {}, [])` | `onMounted(() => {})` |
| `useEffect(() => {}, [x])` | `watch(x, () => {})` |
| `useEffect(() => {})` | `onUpdated(() => {})` |
| `useEffect` return fn | `onUnmounted(() => {})` |
| `useMemo(() => v, [])` | `computed(() => v)` |
| `useCallback(fn, [])` | plain `function` |
| `useRef()` | `ref(null)` |
| `useContext(Ctx)` | `inject('key')` |
| `className` | `class` |
| `htmlFor` | `for` |
| `onClick={fn}` | `@click="fn"` |
| `onChange={fn}` | `@change="fn"` |
| `onSubmit={fn}` | `@submit.prevent="fn"` |
| `style={{ }}` | `:style="{ }"` |
| `{expression}` | `{{ expression }}` |
| JSX spread `{...props}` | `v-bind="props"` |

---

## 🚀 Usage

### Method 1 — Command Palette
Open Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and search:

```
React → Vue: Convert Current File
React → Vue: Convert Selected Code
React → Vue: Convert All Files in Workspace
```

### Method 2 — Keyboard Shortcut
With a `.jsx` / `.tsx` file open:

| Platform | Shortcut |
|----------|----------|
| macOS | `Cmd + Shift + V` |
| Windows / Linux | `Ctrl + Shift + V` |

### Method 3 — Right-Click Context Menu
Right-click anywhere in a `.jsx` / `.tsx` file or in the Explorer panel and select:
> **React → Vue: Convert Current File**

---

## 📖 Example

**Input — React (`Counter.tsx`)**

```tsx
import React, { useState, useEffect } from 'react';

interface Props {
  initialCount: number;
}

const Counter = ({ initialCount }: Props) => {
  const [count, setCount] = useState(initialCount);

  useEffect(() => {
    document.title = `Count: ${count}`;
  }, [count]);

  return (
    <div className="counter">
      <h1>Count: {count}</h1>
      <button onClick={() => setCount(count + 1)}>Increment</button>
      <button onClick={() => setCount(count - 1)}>Decrement</button>
    </div>
  );
};

export default Counter;
```

**Output — Vue 3 (`Counter.vue`)**

```vue
<!-- Converted from React to Vue 3 by React-to-Vue Converter -->
<!-- Component: Counter -->

<template>
  <div class="counter">
    <h1>Count: {{ count }}</h1>
    <button @click="() => count++">Increment</button>
    <button @click="() => count--">Decrement</button>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  initialCount: number;
}>();

const count = ref(props.initialCount); // was: const [count, setCount] = useState(...)

watch(count, () => {
  document.title = `Count: ${count.value}`;
});
</script>

<style scoped>
/* Styles for Counter */
/* TODO: Move inline styles here */
</style>
```

---

## ⚙️ Settings

Configure the extension via **Settings** (`Cmd+,`) → search for `React to Vue`:

| Setting | Default | Description |
|---------|---------|-------------|
| `reactToVue.useCompositionAPI` | `true` | Use `<script setup>` (Composition API) |
| `reactToVue.useTypeScript` | `true` | Generate `lang="ts"` in `<script>` |
| `reactToVue.openResultInNewTab` | `true` | Open converted file beside the original |
| `reactToVue.outputDirectory` | `""` | Custom output directory (empty = same folder) |

---

## 🏗️ How It Works

This extension uses **Babel's AST parser** — the same engine used by tools like Prettier and ESLint — to deeply understand your React code before converting it:

```
React Source (.jsx/.tsx)
        │
        ▼
  Babel Parser (AST)
        │
        ▼
  Traverse & Transform
  ┌─────────────────────┐
  │  Hooks → Composables │
  │  JSX → Template      │
  │  Props → defineProps  │
  │  Events → v-on        │
  └─────────────────────┘
        │
        ▼
  Vue 3 SFC Generator
        │
        ▼
  Output (.vue file)
```

---

## ⚠️ Known Limitations

- **Complex conditional JSX** (`condition ? <A/> : <B/>`) is converted as `{{ }}` expressions — manually add `v-if` / `v-else` for best results
- **`useReducer`** — converted to a comment; use `ref` + methods manually
- **Class components** — not supported; functional components only
- **CSS-in-JS** (styled-components, Emotion) — styles are not extracted automatically
- **Named exports** of multiple components — only the default export is converted
- **Custom hooks** — flagged with `// TODO` comments for manual review

---

## 🛠️ Development

```bash
# Clone and install
git clone https://github.com/your-username/react-to-vue
cd react-to-vue
npm install

# Compile
npm run compile

# Watch mode (auto-recompile on save)
npm run watch

# Launch Extension Development Host
# Press F5 in VS Code
```

### Project Structure

```
src/
├── extension.ts     # Entry point — registers VS Code commands
└── converter.ts     # Core AST-based React → Vue conversion engine
```

---

## 📄 License

MIT © 2026 — React to Vue Converter

---

## 🤝 Contributing

Pull requests are welcome! If you find a React pattern that doesn't convert correctly, please open an issue with a minimal reproducible example.

---

## 🧩 Recommended Extensions & Tools

Use these alongside **React to Vue Converter** for the best migration experience.

---

### 1. 🟢 Vue — Official (by Vue.js)

**Marketplace ID:** `Vue.volar`

The must-have extension for working with `.vue` files. Provides syntax highlighting, IntelliSense, TypeScript support, and template type-checking.

**How to install:**
1. Open VS Code → press `Cmd+Shift+X` (Extensions panel)
2. Search: `Vue Official`
3. Click **Install** on the extension by **Vue.js**

**How to use:**
- Automatically activates when you open any `.vue` file
- Gives you autocomplete inside `<template>`, `<script setup>`, and `<style>`
- Hover over a `ref()` or `computed()` to see its inferred type
- Shows template errors inline (e.g. missing props, wrong event names)

> ⚠️ **Important:** If you previously had **Vetur** installed, disable it — Volar and Vetur conflict with each other.

---

### 2. 🔵 TypeScript Vue Plugin (Volar)

**Marketplace ID:** `Vue.vscode-typescript-vue-plugin`

Enables TypeScript to understand `.vue` file imports — so when you `import MyComp from './MyComp.vue'` in a `.ts` file, TypeScript knows its props and emits.

**How to install:**
1. Open Extensions panel (`Cmd+Shift+X`)
2. Search: `TypeScript Vue Plugin`
3. Install the one by **Vue.js**

**How to use:**
- No configuration needed — activates automatically
- Restart TS Server after installing: `Cmd+Shift+P` → `TypeScript: Restart TS Server`

---

### 3. 🤖 GitHub Copilot

**Marketplace ID:** `GitHub.copilot`

After auto-converting with this extension, Copilot helps you fix the `// TODO` comments left in complex converted code.

**How to install:**
1. Open Extensions panel → search `GitHub Copilot`
2. Install and sign in with your GitHub account
3. Requires a Copilot subscription (free tier available)

**How to use with converted Vue files:**
- After conversion, place your cursor on a `// TODO` comment
- Press `Cmd+I` to open Copilot inline chat
- Type: *"Convert this useReducer pattern to Vue 3 ref + methods"*
- Copilot generates the fix inline — press `Tab` to accept

**Useful prompts after conversion:**
```
"Add v-if / v-else for the conditional rendering on line X"
"Replace the TODO hook with the correct Vue 3 equivalent"
"Add proper TypeScript types to these defineProps"
"Convert the inline styles to scoped CSS at the bottom"
```

---

### 4. 🔗 Veaury (npm library — for gradual migration)

Not a VS Code extension, but essential if you're migrating a **large codebase** incrementally and need React and Vue components to coexist.

**How to install:**
```bash
npm install veaury
```

**How to use Vue components inside React:**
```tsx
import { applyVueInReact } from 'veaury'
import MyVueComponent from './MyVueComponent.vue'

// Wrap the Vue component for use in React
const MyVue = applyVueInReact(MyVueComponent)

export default function App() {
  return <MyVue title="Hello from Vue!" />
}
```

**How to use React components inside Vue:**
```vue
<script setup>
import { applyReactInVue } from 'veaury'
import MyReactComponent from './MyReactComponent.jsx'

const MyReact = applyReactInVue(MyReactComponent)
</script>

<template>
  <!-- Use the React component inside a Vue template -->
  <MyReact :title="'Hello from React!'" />
</template>
```

> 💡 This lets you convert components **one at a time** without breaking the running app.

---

### 5. 🌐 cross-framework (CLI tool — for batch conversion)

A compiler-based CLI alternative for batch-converting files from the terminal.

**How to install:**
```bash
npm install -g cross-framework
```

**How to use:**
```bash
# Convert a single file
npx cross-framework convert --from react --to vue ./src/components/Button.tsx

# Convert an entire folder
npx cross-framework convert --from react --to vue ./src/components/
```

> Use this as a complement to the VS Code extension for large projects where you want to convert many files at once from the terminal.

---

### 📋 Quick Reference — Extension Summary

| Extension / Tool | Purpose | Install |
|-----------------|---------|---------|
| **Vue — Official** | `.vue` file support in VS Code | VS Code Marketplace |
| **TS Vue Plugin** | TypeScript understands `.vue` imports | VS Code Marketplace |
| **GitHub Copilot** | Fix `// TODO` items after conversion | VS Code Marketplace |
| **Veaury** | Mix React + Vue during migration | `npm install veaury` |
| **cross-framework** | CLI batch converter | `npm install -g cross-framework` |

---

## 🔗 Useful Links

- [Vue 3 Composition API Docs](https://vuejs.org/guide/extras/composition-api-faq.html)
- [Vue 3 Migration Guide](https://v3-migration.vuejs.org/)
- [Veaury on GitHub](https://github.com/devilwjp/veaury)
- [Vue Official Extension](https://marketplace.visualstudio.com/items?itemName=Vue.volar)

