# @setemiojo/playground-vue

## 0.6.1

### Patch Changes

- Fix the preview collapsing to zero height inside `ResizablePanel`: the editor and output panel now fill their container
- Add a README and the MIT licence text to the published package
- Updated dependencies
  - @setemiojo/playground-core@0.6.1

## 0.6.0

### Minor Changes

- Lazy-load `@xterm/xterm` and `@xterm/addon-fit` in `Terminal.vue` and defer `<Terminal>` mounting in `PlaygroundPanel.vue` until the Terminal tab is opened (`dist/index.js` reduced from `101.1 KB` to `9.8 KB` gz)
- Deduplicate playground stylesheet by importing `@setemiojo/playground-core/styles` and include `src/styles` in published package files

### Patch Changes

- Fix review bugs across `usePlayground`, `Terminal.vue`, `PlaygroundPanel.vue`, `PlaygroundPreview.vue`, `PlaygroundEditor.vue`, `PlaygroundTerminal.vue`, `PlaygroundFileTree.vue`, `FileTreeNode.vue`, and `ResizablePanel.vue`
- Upgrade `@vitejs/plugin-vue` to `^6.0.7` and add Vue component tests (`playground-panel.test.ts`, `terminal.test.ts`)
- Updated dependencies
  - `@setemiojo/playground-core@0.6.0`
