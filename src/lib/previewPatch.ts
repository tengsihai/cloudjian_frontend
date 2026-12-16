/**
 * 预览区增量 DOM 更新。
 *
 * 分屏预览会随输入刷新 Markdown；直接替换 innerHTML 会重建整棵子树，导致图片、
 * Mermaid、思维导图、媒体与代码块复制按钮在每次预览更新时闪一下。这里用内容键
 * 复用未变化的节点：模板内容没变就直接跳过整个旧子树（保留 hydration 后的状态）
 * 以及浏览器已加载的图片 / 媒体实例。
 */

const desiredKeys = new WeakMap<Node, string>();

class KeyBuilder {
  private h1 = 0x811c9dc5;
  private h2 = 0x9e3779b9;

  add(value: string) {
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      this.h1 = Math.imul(this.h1 ^ code, 0x01000193);
      this.h2 = Math.imul(this.h2 ^ code, 0x85ebca6b);
    }
    this.h1 = Math.imul(this.h1 ^ 0x1f, 0x01000193);
    this.h2 = Math.imul(this.h2 ^ 0x9e, 0xc2b2ae35);
    return this;
  }

  finish() {
    return `${(this.h1 >>> 0).toString(16)}:${(this.h2 >>> 0).toString(16)}`;
  }
}

function isManagedNode(node: Node) {
  return node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE;
}

function managedChildren(node: Node) {
  return Array.from(node.childNodes).filter(isManagedNode);
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

function computeKey(node: Node, cache: WeakMap<Node, string>): string {
  const cached = cache.get(node);
  if (cached !== undefined) return cached;

  let key: string;
  if (node.nodeType === Node.TEXT_NODE) {
    key = new KeyBuilder().add('T').add('\u0000').add(node.nodeValue ?? '').finish();
  } else if (isElement(node)) {
    const builder = new KeyBuilder();
    builder.add('E').add('\u0000').add(node.namespaceURI ?? '').add('\u0000').add(node.tagName);
    const attributes = Array.from(node.attributes).sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
    for (const attribute of attributes) {
      builder.add('\u0001').add(attribute.name).add('=').add(attribute.value);
    }
    for (const child of managedChildren(node)) {
      builder.add('\u0002').add(computeKey(child, cache));
    }
    key = builder.finish();
  } else {
    key = new KeyBuilder().add('?').add('\u0000').add(String(node.nodeType)).finish();
  }
  cache.set(node, key);
  return key;
}

function copyTemplateKeys(target: Node, template: Node, cache: WeakMap<Node, string>) {
  desiredKeys.set(target, computeKey(template, cache));
  if (!isElement(template) || !isElement(target)) return;
  const templateChildren = managedChildren(template);
  const targetChildren = managedChildren(target);
  const count = Math.min(templateChildren.length, targetChildren.length);
  for (let index = 0; index < count; index += 1) {
    copyTemplateKeys(targetChildren[index], templateChildren[index], cache);
  }
}

function isPlaceholderAssetSrc(value: string | null) {
  return value !== null && value.includes('data:image/gif');
}

function sameIdentityAttribute(oldEl: Element, newEl: Element, name: string) {
  return oldEl.getAttribute(name) === newEl.getAttribute(name);
}

function compatibleNodes(oldNode: Node, newNode: Node): boolean {
  if (oldNode.nodeType !== newNode.nodeType) return false;
  if (oldNode.nodeType === Node.TEXT_NODE) return true;
  if (!isElement(oldNode) || !isElement(newNode)) return false;
  if (oldNode.namespaceURI !== newNode.namespaceURI || oldNode.tagName !== newNode.tagName) return false;

  // Mermaid / 思维导图节点可能承载 hydration 后的渲染结果；内容键不一致时直接换新节点重建。
  if (
    oldNode.hasAttribute('data-mermaid') ||
    newNode.hasAttribute('data-mermaid') ||
    oldNode.hasAttribute('data-mindmap') ||
    newNode.hasAttribute('data-mindmap')
  ) {
    return false;
  }
  if (
    (oldNode.hasAttribute('data-asset-id') || newNode.hasAttribute('data-asset-id')) &&
    !sameIdentityAttribute(oldNode, newNode, 'data-asset-id')
  ) {
    return false;
  }
  if (
    (oldNode.hasAttribute('data-file-id') || newNode.hasAttribute('data-file-id')) &&
    !sameIdentityAttribute(oldNode, newNode, 'data-file-id')
  ) {
    return false;
  }
  return true;
}

function syncAttributes(oldEl: Element, newEl: Element) {
  const sameFileId =
    oldEl.hasAttribute('data-file-id') &&
    oldEl.getAttribute('data-file-id') === newEl.getAttribute('data-file-id');
  const preserveAssetSrc =
    oldEl.tagName === 'IMG' &&
    oldEl.hasAttribute('data-asset-id') &&
    oldEl.getAttribute('data-asset-id') === newEl.getAttribute('data-asset-id') &&
    isPlaceholderAssetSrc(newEl.getAttribute('src'));

  for (const attribute of Array.from(newEl.attributes)) {
    // 资源图片的 src 已由 hydrateAssetImages 换成真实地址，不能被模板占位 gif 覆盖。
    if (attribute.name === 'src' && preserveAssetSrc && oldEl.hasAttribute('src')) {
      if (oldEl.getAttribute('src') !== attribute.value) continue;
    }
    if (oldEl.getAttribute(attribute.name) !== attribute.value) {
      oldEl.setAttribute(attribute.name, attribute.value);
    }
  }

  for (const attribute of Array.from(oldEl.attributes)) {
    if (newEl.hasAttribute(attribute.name)) continue;
    const keepRuntime =
      (sameFileId && (attribute.name === 'src' || attribute.name === 'data-media-unavailable')) ||
      (preserveAssetSrc && attribute.name === 'src');
    if (keepRuntime) continue;
    oldEl.removeAttribute(attribute.name);
  }
}

interface OldEntry {
  node: Node;
  key: string | null;
  morphTarget: Node;
  isWrapper: boolean;
  used: boolean;
}

function collectOldEntries(parent: Node): OldEntry[] {
  const entries: OldEntry[] = [];
  for (const child of Array.from(parent.childNodes)) {
    const key = desiredKeys.get(child);
    if (key !== undefined) {
      entries.push({ node: child, key, morphTarget: child, isWrapper: false, used: false });
      continue;
    }
    if (isElement(child) && child.classList.contains('md-code-block')) {
      const pre = Array.from(child.children).find((element) => element.tagName === 'PRE');
      const preKey = pre ? desiredKeys.get(pre) : undefined;
      if (pre && preKey !== undefined) {
        entries.push({ node: child, key: preKey, morphTarget: pre, isWrapper: true, used: false });
        continue;
      }
    }
    entries.push({ node: child, key: null, morphTarget: child, isWrapper: false, used: false });
  }
  return entries;
}

function morphNode(
  oldNode: Node,
  newNode: Node,
  newKey: string,
  templateKeys: WeakMap<Node, string>,
) {
  if (oldNode.nodeType === Node.TEXT_NODE) {
    if (oldNode.nodeValue !== newNode.nodeValue) oldNode.nodeValue = newNode.nodeValue;
    desiredKeys.set(oldNode, newKey);
    return;
  }
  if (!isElement(oldNode) || !isElement(newNode)) return;
  syncAttributes(oldNode, newNode);
  reconcileChildren(oldNode, newNode, templateKeys);
  desiredKeys.set(oldNode, newKey);
}

function placeNodes(parent: Node, nodes: Node[]) {
  let next: Node | null = null;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (node.parentNode !== parent || node.nextSibling !== next) {
      parent.insertBefore(node, next);
    }
    next = node;
  }
}

function reconcileChildren(
  parent: Node,
  newParent: Node,
  templateKeys: WeakMap<Node, string>,
) {
  const oldEntries = collectOldEntries(parent);
  const newChildren = managedChildren(newParent);

  const byKey = new Map<string, OldEntry[]>();
  for (const entry of oldEntries) {
    if (entry.key === null) continue;
    const list = byKey.get(entry.key);
    if (list) list.push(entry);
    else byKey.set(entry.key, [entry]);
  }

  const newKeyList = newChildren.map((child) => computeKey(child, templateKeys));
  const exactEntries = new Map<number, OldEntry>();
  for (let index = 0; index < newChildren.length; index += 1) {
    const candidates = byKey.get(newKeyList[index]);
    if (!candidates) continue;
    const match = candidates.find((entry) => !entry.used);
    if (!match) continue;
    match.used = true;
    exactEntries.set(index, match);
  }

  interface Plan {
    placement: Node;
    entry?: OldEntry;
    morphTarget?: Node;
    create?: boolean;
  }
  const plans: Plan[] = new Array(newChildren.length);

  for (let index = 0; index < newChildren.length; index += 1) {
    const newNode = newChildren[index];
    const newKey = newKeyList[index];
    const exact = exactEntries.get(index);
    if (exact) {
      plans[index] = { placement: exact.node, entry: exact };
      continue;
    }

    let match: OldEntry | null = null;
    const tryEntry = (entry: OldEntry | undefined) => {
      if (!entry || entry.used || entry.key === null) return null;
      return compatibleNodes(entry.morphTarget, newNode) ? entry : null;
    };
    match = tryEntry(oldEntries[index]);
    if (!match) {
      for (const entry of oldEntries) {
        match = tryEntry(entry);
        if (match) break;
      }
    }

    if (match) {
      match.used = true;
      morphNode(match.morphTarget, newNode, newKey, templateKeys);
      plans[index] = {
        placement: match.node,
        entry: match,
        morphTarget: match.morphTarget,
      };
      continue;
    }

    const clone = newNode.cloneNode(true) as Node;
    copyTemplateKeys(clone, newNode, templateKeys);
    plans[index] = { placement: clone, create: true };
  }

  const oldToPlacement = new Map<Node, Node>();
  for (const plan of plans) {
    if (!plan.entry) continue;
    oldToPlacement.set(plan.entry.node, plan.placement);
    oldToPlacement.set(plan.entry.morphTarget, plan.placement);
  }

  const keepEditButton =
    isElement(newParent) && newParent.matches('.md-mindmap-preview, .md-svg.md-mindmap-svg');
  const keepRuntime = new Set<Node>();
  const runtimeSuffix: Node[] = [];
  const runtimeAfter = new Map<Node, Node[]>();

  for (const entry of oldEntries) {
    if (entry.key !== null || entry.used) continue;
    const node = entry.node;
    if (isElement(node) && node.matches('[data-mindmap-edit]') && keepEditButton) {
      keepRuntime.add(node);
      runtimeSuffix.push(node);
      continue;
    }
    if (isElement(node) && node.classList.contains('md-media-error')) {
      const host = node.previousElementSibling;
      const placement = host ? oldToPlacement.get(host) : undefined;
      if (placement) {
        keepRuntime.add(node);
        const after = runtimeAfter.get(placement);
        if (after) after.push(node);
        else runtimeAfter.set(placement, [node]);
      }
    }
  }

  for (const entry of oldEntries) {
    if (entry.key !== null) {
      if (!entry.used) entry.node.parentNode?.removeChild(entry.node);
      continue;
    }
    if (!keepRuntime.has(entry.node)) entry.node.parentNode?.removeChild(entry.node);
  }

  const desiredNodes: Node[] = [];
  for (const plan of plans) {
    desiredNodes.push(plan.placement);
    const after = runtimeAfter.get(plan.placement);
    if (after) desiredNodes.push(...after);
  }
  desiredNodes.push(...runtimeSuffix);
  placeNodes(parent, desiredNodes);
}

/** 用新的 Markdown HTML 增量更新预览容器，保留未变化子树及其已加载资源。 */
export function patchPreviewHtml(container: HTMLElement, html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const templateKeys = new WeakMap<Node, string>();
  reconcileChildren(container, template.content, templateKeys);
}
