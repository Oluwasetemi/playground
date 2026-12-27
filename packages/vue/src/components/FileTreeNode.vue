<script setup lang="ts">
import type { FileNode } from '@setemiojo/playground-core'

defineProps<{ node: FileNode }>()
defineEmits<{ (e: 'fileClick', path: string): void }>()
</script>

<template>
  <button v-if="node.type === 'file'" type="button" class="file-node" @click="$emit('fileClick', node.path)">
    <span class="file-icon" aria-hidden="true">📄</span>
    <span class="file-name">{{ node.name }}</span>
  </button>
  <details v-else class="directory-node" open>
    <summary>
      <span class="folder-icon" aria-hidden="true">📁</span>
      <span class="folder-name">{{ node.name }}</span>
    </summary>
    <div class="directory-children">
      <FileTreeNode
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        @file-click="$emit('fileClick', $event)"
      />
    </div>
  </details>
</template>
