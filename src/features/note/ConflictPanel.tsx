import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type UIEvent } from 'react';
import type { NoteDetail } from '../../lib/types';
import { ConfirmDialog } from '../../components/Overlays';
import { Button } from '../../ui';
import { useI18n } from '../../app/useI18n';

export type Decision = 'pending' | 'accept' | 'reject';

export type DiffHunk = {
  id: number;
  /** 我的版本中的行范围（0-based，[mineStart, mineEnd)）。 */
  mineStart: number;
  mineEnd: number;
  /** 服务端版本中的行范围（0-based，[serverStart, serverEnd)）。 */
  serverStart: number;
  serverEnd: number;
  mineLines: string[];
  serverLines: string[];
};

export type LineDiff = {
  hunks: DiffHunk[];
  mineChanged: Set<number>;
  serverChanged: Set<number>;
};

/** 行级 LCS 差异；超大文本退化为单一差异块，避免阻塞渲染。 */
export function computeLineDiff(mineText: string, serverText: string): LineDiff {
  const mineAll = mineText.split('\n');
  const serverAll = serverText.split('\n');
  let prefix = 0;
  while (prefix < mineAll.length && prefix < serverAll.length && mineAll[prefix] === serverAll[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < mineAll.length - prefix &&
    suffix < serverAll.length - prefix &&
    mineAll[mineAll.length - 1 - suffix] === serverAll[serverAll.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const mine = mineAll.slice(prefix, mineAll.length - suffix);
  const server = serverAll.slice(prefix, serverAll.length - suffix);
  const hunks: DiffHunk[] = [];
  const mineChanged = new Set<number>();
  const serverChanged = new Set<number>();
  if (!mine.length && !server.length) return { hunks, mineChanged, serverChanged };

  const pushWholeHunk = () => {
    for (let index = 0; index < mine.length; index += 1) mineChanged.add(prefix + index);
    for (let index = 0; index < server.length; index += 1) serverChanged.add(prefix + index);
    hunks.push({
      id: 0,
      mineStart: prefix,
      mineEnd: prefix + mine.length,
      serverStart: prefix,
      serverEnd: prefix + server.length,
      mineLines: mine,
      serverLines: server,
    });
  };

  const rows = mine.length + 1;
  const cols = server.length + 1;
  if (rows * cols > 1_000_000) {
    pushWholeHunk();
    return { hunks, mineChanged, serverChanged };
  }

  const dp = new Uint32Array(rows * cols);
  for (let i = mine.length - 1; i >= 0; i -= 1) {
    for (let j = server.length - 1; j >= 0; j -= 1) {
      dp[i * cols + j] =
        mine[i] === server[j]
          ? dp[(i + 1) * cols + j + 1] + 1
          : Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1]);
    }
  }

  let current: Omit<DiffHunk, 'id'> | null = null;
  const flush = () => {
    if (!current) return;
    hunks.push({ id: hunks.length, ...current });
    current = null;
  };
  let i = 0;
  let j = 0;
  while (i < mine.length || j < server.length) {
    if (i < mine.length && j < server.length && mine[i] === server[j]) {
      flush();
      i += 1;
      j += 1;
      continue;
    }
    const canDelete = i < mine.length;
    const canInsert = j < server.length;
    const takeDelete = canDelete && (!canInsert || dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]);
    if (!current) {
      current = {
        mineStart: prefix + i,
        mineEnd: prefix + i,
        serverStart: prefix + j,
        serverEnd: prefix + j,
        mineLines: [],
        serverLines: [],
      };
    }
    if (takeDelete) {
      current.mineLines.push(mine[i]);
      current.mineEnd = prefix + i + 1;
      mineChanged.add(prefix + i);
      i += 1;
    } else {
      current.serverLines.push(server[j]);
      current.serverEnd = prefix + j + 1;
      serverChanged.add(prefix + j);
      j += 1;
    }
  }
  flush();
  return { hunks, mineChanged, serverChanged };
}

function hunkLines(hunk: DiffHunk, decision: Decision): string[] {
  return decision === 'accept' ? hunk.serverLines : hunk.mineLines;
}

/** 在 lines 中从 expected 附近查找 target 序列；找不到返回 -1。 */
function findSequence(lines: string[], target: string[], expected: number): number {
  if (!target.length) return -1;
  const maxStart = lines.length - target.length;
  if (maxStart < 0) return -1;
  const matchesAt = (start: number) => {
    for (let offset = 0; offset < target.length; offset += 1) {
      if (lines[start + offset] !== target[offset]) return false;
    }
    return true;
  };
  const clamped = Math.max(0, Math.min(maxStart, expected));
  if (matchesAt(clamped)) return clamped;
  for (let distance = 1; distance <= lines.length; distance += 1) {
    const right = clamped + distance;
    if (right <= maxStart && matchesAt(right)) return right;
    const left = clamped - distance;
    if (left >= 0 && matchesAt(left)) return left;
  }
  return -1;
}

/** 计算每个差异块在当前合并结果中的起始行；考虑已采用块带来的行数偏移。 */
function locateHunkStarts(lines: string[], hunks: DiffHunk[], decisions: Decision[]): number[] {
  const starts: number[] = [];
  let cursor = 0;
  let delta = 0;
  for (let index = 0; index < hunks.length; index += 1) {
    const hunk = hunks[index];
    const decision = decisions[index] ?? 'pending';
    const current = hunkLines(hunk, decision);
    const expected = Math.max(cursor, Math.min(lines.length, hunk.mineStart + delta));
    if (!current.length) {
      starts.push(expected);
      cursor = Math.max(cursor, expected);
    } else {
      const found = findSequence(lines, current, expected);
      const actual = found >= 0 ? found : Math.max(0, Math.min(lines.length, expected));
      starts.push(actual);
      cursor = Math.min(lines.length, actual + current.length);
    }
    if (decision === 'accept') delta += hunk.serverLines.length - hunk.mineLines.length;
  }
  return starts;
}

/** 按差异块决策更新合并文本（best-effort：手动改写后找不到原块则不改文本）。 */
export function applyDecision(
  mergedText: string,
  hunks: DiffHunk[],
  decisions: Decision[],
  index: number,
  next: Decision,
): string {
  const hunk = hunks[index];
  const currentDecision = decisions[index] ?? 'pending';
  if (currentDecision === next) return mergedText;
  const oldLines = hunkLines(hunk, currentDecision);
  const newLines = hunkLines(hunk, next);
  if (oldLines === newLines) return mergedText;
  const lines = mergedText.split('\n');
  const starts = locateHunkStarts(lines, hunks, decisions);
  const expected = starts[index] ?? lines.length;
  if (!oldLines.length) {
    const pos = Math.max(0, Math.min(lines.length, expected));
    lines.splice(pos, 0, ...newLines);
    return lines.join('\n');
  }
  const pos = findSequence(lines, oldLines, expected);
  if (pos < 0) return mergedText;
  lines.splice(pos, oldLines.length, ...newLines);
  return lines.join('\n');
}

export function ConflictPanel({
  open,
  server,
  mine,
  busy,
  onApply,
  onOverwrite,
  onDiscard,
}: {
  open: boolean;
  server: (NoteDetail & { etag: string }) | null;
  mine: { title: string; content: string };
  busy: boolean;
  onApply: (content: string) => void;
  onOverwrite: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const [merged, setMerged] = useState(mine.content);
  // 打开冲突面板时快照「我的版本」：即使背后编辑器仍收到输入，也不能重置用户已做的合并决策。
  const [mineSnapshot, setMineSnapshot] = useState(mine.content);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [confirm, setConfirm] = useState<'overwrite' | 'discard' | null>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const conflictKeyRef = useRef<string | null>(null);

  const serverText = server?.content ?? '';
  const diff = useMemo(() => computeLineDiff(mineSnapshot, serverText), [mineSnapshot, serverText]);
  const hunks = diff.hunks;
  const resolvedDecisions = useMemo(
    () => hunks.map((_, index) => decisions[index] ?? 'pending'),
    [hunks, decisions],
  );
  const pendingCount = resolvedDecisions.filter((decision) => decision === 'pending').length;
  const mineLines = useMemo(() => mineSnapshot.split('\n'), [mineSnapshot]);
  const serverLines = useMemo(() => serverText.split('\n'), [serverText]);
  const mergedLines = useMemo(() => merged.split('\n'), [merged]);
  const mergedLineClasses = useMemo(() => {
    const classes: Array<'pending' | 'accepted' | null> = new Array(mergedLines.length).fill(null);
    const starts = locateHunkStarts(mergedLines, hunks, resolvedDecisions);
    hunks.forEach((hunk, index) => {
      const decision = resolvedDecisions[index];
      if (decision === 'reject') return;
      const lines = decision === 'accept' ? hunk.serverLines : hunk.mineLines;
      if (!lines.length) return;
      const start = starts[index] ?? 0;
      const className = decision === 'accept' ? 'accepted' : 'pending';
      for (let offset = 0; offset < lines.length && start + offset < classes.length; offset += 1) {
        classes[start + offset] = className;
      }
    });
    return classes;
  }, [mergedLines, hunks, resolvedDecisions]);

  useEffect(() => {
    if (!open || !server) {
      conflictKeyRef.current = null;
      return;
    }
    const key = `${server.note_id}:${server.etag || server.version}`;
    if (conflictKeyRef.current === key) return;
    conflictKeyRef.current = key;
    setMineSnapshot(mine.content);
    setMerged(mine.content);
    setDecisions([]);
    setConfirm(null);
  }, [open, server, mine.content]);

  useEffect(() => {
    if (!open || !server) return undefined;
    // 初始焦点移入面板，关闭后归还给触发元素。
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    return () => {
      previous?.focus?.();
    };
  }, [open, server]);

  if (!open || !server) return null;

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((node) => !node.hasAttribute('aria-hidden'));
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === panel || !panel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || active === panel || !panel.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function decide(index: number, next: Decision) {
    const base = resolvedDecisions.slice();
    if (base[index] === next) return;
    const nextMerged = applyDecision(merged, hunks, base, index, next);
    base[index] = next;
    setMerged(nextMerged);
    setDecisions(base);
  }

  function decideAll(next: Decision) {
    let text = merged;
    const base = resolvedDecisions.slice();
    for (let index = 0; index < hunks.length; index += 1) {
      if (base[index] === next) continue;
      text = applyDecision(text, hunks, base, index, next);
      base[index] = next;
    }
    setMerged(text);
    setDecisions(base);
  }

  function syncScroll(event: UIEvent<HTMLTextAreaElement>) {
    const pre = highlightRef.current;
    if (!pre) return;
    pre.scrollTop = event.currentTarget.scrollTop;
    pre.scrollLeft = event.currentTarget.scrollLeft;
  }

  return (
    <>
      <div className="conflict-scrim" aria-hidden="true" />
      <div
        ref={panelRef}
        className="conflict"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
        tabIndex={-1}
        onKeyDown={trapFocus}
      >
        <div className="modal-head">
          <h2 id="conflict-title">{t('这篇笔记已在其他窗口更新，请选择保留方式')}</h2>
          <span className="sp" />
          <span className="caption">{t('服务端 v{version}', { version: server.version })}</span>
        </div>
        <div className="conflict-body">
          <section className="conflict-col">
            <header>{t('服务端版本')}</header>
            <pre>
              {serverText
                ? serverLines.map((line, index) => (
                    <span
                      key={index}
                      className={`conflict-line${diff.serverChanged.has(index) ? ' changed-server' : ''}`}
                    >
                      {line || ' '}
                    </span>
                  ))
                : t('（空）')}
            </pre>
          </section>
          <section className="conflict-col">
            <header>{t('我的版本')}</header>
            <pre>
              {mineSnapshot
                ? mineLines.map((line, index) => (
                    <span
                      key={index}
                      className={`conflict-line${diff.mineChanged.has(index) ? ' changed-mine' : ''}`}
                    >
                      {line || ' '}
                    </span>
                  ))
                : t('（空）')}
            </pre>
          </section>
          <section className="conflict-col conflict-merge-col">
            <header>{t('合并结果（可编辑）')}</header>
            {hunks.length > 0 && (
              <div className="conflict-hunks">
                <div className="conflict-hunks-head">
                  <span>{t('服务端差异 {count} 处', { count: hunks.length })}</span>
                  {pendingCount > 0 && (
                    <span className="badge warn">{t('未处理 {count}', { count: pendingCount })}</span>
                  )}
                  <span className="sp" />
                  <button type="button" className="conflict-bulk-btn" onClick={() => decideAll('accept')}>
                    {t('全部采用服务端')}
                  </button>
                  <button type="button" className="conflict-bulk-btn" onClick={() => decideAll('reject')}>
                    {t('全部保留我的')}
                  </button>
                </div>
                {hunks.map((hunk, index) => {
                  const decision = resolvedDecisions[index];
                  return (
                    <div key={hunk.id} className={`conflict-hunk ${decision}`}>
                      <pre>{hunk.serverLines.length ? hunk.serverLines.join('\n') : t('（服务端删除此段）')}</pre>
                      <div className="conflict-hunk-foot">
                        <span className="caption">
                          {decision === 'accept'
                            ? t('已采用服务端')
                            : decision === 'reject'
                              ? t('已保留我的')
                              : t('待处理')}
                        </span>
                        <span className="sp" />
                        <button
                          type="button"
                          className={`conflict-hunk-btn${decision === 'accept' ? ' on' : ''}`}
                          onClick={() => decide(index, 'accept')}
                        >
                          {t('采用服务端')}
                        </button>
                        <button
                          type="button"
                          className={`conflict-hunk-btn${decision === 'reject' ? ' on' : ''}`}
                          onClick={() => decide(index, 'reject')}
                        >
                          {t('保留我的')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="conflict-merge">
              <pre ref={highlightRef} className="conflict-merge-highlight" aria-hidden="true">
                {mergedLines.map((line, index) => (
                  <span
                    key={index}
                    className={`conflict-line${mergedLineClasses[index] ? ` ${mergedLineClasses[index]}` : ''}`}
                  >
                    {line || ' '}
                  </span>
                ))}
              </pre>
              <textarea
                value={merged}
                onChange={(event) => setMerged(event.target.value)}
                onScroll={syncScroll}
                spellCheck={false}
                aria-label={t('合并结果（可编辑）')}
              />
            </div>
          </section>
        </div>
        <div className="conflict-foot">
          <span className="caption">
            {pendingCount > 0
              ? t('还有 {count} 处差异未处理，处理后才可应用合并结果', { count: pendingCount })
              : t('默认以「我的版本」为底，请确认最终内容后再保存。')}
          </span>
          <span className="sp" />
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirm('discard')}>
            {t('放弃我的修改')}
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={() => setConfirm('overwrite')}>
            {t('覆盖服务端')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy || pendingCount > 0}
            onClick={() => {
              if (pendingCount > 0) return;
              onApply(merged);
            }}
          >
            {busy ? t('保存中…') : t('应用合并结果')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirm === 'overwrite'}
        layer={60}
        title={t('覆盖服务端')}
        body={t('服务端上其他窗口保存的内容会被你的版本覆盖，且不会保留为版本历史。确定继续吗？')}
        confirmText={t('覆盖服务端')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={onOverwrite}
      />
      <ConfirmDialog
        open={confirm === 'discard'}
        layer={60}
        title={t('放弃我的修改')}
        body={t('当前未保存的修改会被丢弃，编辑器将载入服务端最新内容。此操作无法撤销。')}
        confirmText={t('放弃我的修改')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={onDiscard}
      />
    </>
  );
}
