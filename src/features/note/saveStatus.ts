export interface SaveStatusInput {
  saveErrorStatus: number | null;
  saving: boolean;
  dirty: boolean;
  isLocalNew: boolean;
  t: (text: string) => string;
}

export interface SaveStatusResult {
  text: string;
  className: 'error' | 'saving' | 'saved';
}

/** 工具栏保存状态胶囊的文案与样式；409 暂缓自动保存时明确显示已暂停。 */
export function describeSaveStatus({
  saveErrorStatus,
  saving,
  dirty,
  isLocalNew,
  t,
}: SaveStatusInput): SaveStatusResult {
  const text =
    saveErrorStatus === 409
      ? t('自动保存已暂停')
      : saveErrorStatus !== null
        ? t('保存失败')
        : saving || dirty
          ? t('自动保存中…')
          : isLocalNew
            ? t('已保存到本地')
            : t('已保存');
  const className: SaveStatusResult['className'] =
    saveErrorStatus !== null ? 'error' : saving || dirty ? 'saving' : 'saved';
  return { text, className };
}
