import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Dropdown, IconButton, Tooltip } from '../ui';
import type { MenuProps } from '../ui';
import { Contrast, Database, FileText, Network, Search, Notebook, NotebookPen, Plus, Settings as SettingsGlyph, Share2, ShieldCheck, PanelLeft, LogOut, Languages, Users } from 'lucide-react';
import { canNavigate, requestNewNotebook, requestNewNote } from '../lib/events';
import { api } from '../lib/api';
import { ApiError } from '../lib/errors';
import { usePaneWidth } from '../lib/usePaneWidth';
import { formatTime } from '../lib/format';
import { LANG_LABEL } from '../lib/i18n';
import type { Theme, UiLang } from '../lib/types';
import { useAuth } from '../app/AuthContext';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { TaskCenterProvider } from '../app/TaskCenter';
import { useToast } from '../app/ToastContext';
import { MineTree, SharedTree } from './SidebarTree';
import { SearchPalette } from './SearchPalette';
import { MenuLabel } from './MenuLabel';

const SIDE_STORAGE_KEY = 'cloudjian.layout.side';
const SIDE_COLLAPSED_KEY = 'cloudjian.sidebar.collapsed';
// 收起后的图标栏宽度；旧版是 76px，偏宽。
const RAIL_WIDTH = 56;
const IS_MAC_PLATFORM =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(`${navigator.platform} ${navigator.userAgent}`);

// 旧版收起宽度 76px 会留在本地存储里，升级后迁移到新的 56px。
if (
  localStorage.getItem(SIDE_COLLAPSED_KEY) === '1' &&
  !(Number(localStorage.getItem(SIDE_STORAGE_KEY)) > 76)
) {
  localStorage.setItem(SIDE_STORAGE_KEY, String(RAIL_WIDTH));
}

export function AppShell() {
  const { session, signOut } = useAuth();
  const { profile, uiLang, theme, applyTheme, applyLanguage, saveProfile, refreshProfile } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const sideWidth = usePaneWidth(
    SIDE_STORAGE_KEY,
    localStorage.getItem(SIDE_COLLAPSED_KEY) === '1' ? RAIL_WIDTH : 216,
    RAIL_WIDTH,
    () => {
      const list = Number(localStorage.getItem('cloudjian.layout.list')) || 300;
      return Math.max(RAIL_WIDTH, Math.min(360, window.innerWidth - list - 480 - 12));
    },
  );
  // 拖到 128px 以下自动进入图标栏形态；再往左最小 56px
  const rail = sideWidth.width <= 128;

  useEffect(() => {
    localStorage.setItem(SIDE_COLLAPSED_KEY, rail ? '1' : '0');
  }, [rail]);

  function toggleSidebar() {
    sideWidth.setWidth(rail ? 216 : RAIL_WIDTH);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const section = useMemo(() => {
    if (location.pathname.startsWith('/shared')) return 'shared';
    if (location.pathname.startsWith('/graph')) return 'graph';
    if (location.pathname.startsWith('/settings')) return 'settings';
    if (location.pathname.startsWith('/admin')) return 'admin';
    return 'notes';
  }, [location.pathname]);

  const treeParams = new URLSearchParams(location.search);
  const currentDir = treeParams.get('dir') ?? '';
  const currentShare = treeParams.get('share') ?? '';
  const incomingShares = useQuery({
    queryKey: ['shares', 'incoming', 'tree'],
    queryFn: () => api.getShares({ scope: 'incoming', page_size: 50 }),
    enabled: section === 'shared',
  });
  const currentShareItem = incomingShares.data?.items.find((item) => item.share_id === currentShare);
  // 共享只读 / 单篇共享不提供新建入口；只有可编辑的笔记本共享保留。
  const canCreateInShared =
    currentShareItem?.target_type === 'dir' && currentShareItem.level === 'edit';
  const showCreate =
    section === 'notes' || (section === 'shared' && canCreateInShared);
  // 从笔记工作台进入图谱时带上当前笔记本；图谱页已选笔记本时保留 ?dir=。
  const graphTo =
    section !== 'shared' && currentDir
      ? `/graph?dir=${encodeURIComponent(currentDir)}`
      : '/graph';

  const hasSplitter =
    (section === 'notes' || section === 'shared') &&
    Boolean(new URLSearchParams(location.search).get('dir'));
  const hasList = hasSplitter;

  const langMenu: MenuProps = {
    items: (Object.keys(LANG_LABEL) as UiLang[]).map((key) => ({
      key,
      label: <MenuLabel active={uiLang === key}>{LANG_LABEL[key]}</MenuLabel>,
    })),
    onClick: async ({ key }) => {
      const lang = key as UiLang;
      // 先即时预览，再落库；失败时保持预览并提示
      applyLanguage(lang);
      try {
        await saveProfile({ ui_lang: lang });
        toast(t('界面语言已切换为 {lang}', { lang: LANG_LABEL[lang] }));
      } catch (err) {
        if (err instanceof ApiError && err.status === 412) {
          // 偏好已被其他设备修改：重新拉取服务端值并提示刷新，避免继续用旧 ETag。
          await refreshProfile().catch(() => undefined);
          toast(t('设置已被修改，请刷新'), 'error');
          return;
        }
        applyLanguage(uiLang);
        toast(t('语言切换失败，请稍后重试'), 'error');
      }
    },
  };

  const themeMenu: MenuProps = {
    items: (['system', 'light', 'dark'] as Theme[]).map((key) => ({
      key,
      label: (
        <MenuLabel active={theme === key}>
          {key === 'system' ? t('跟随系统') : key === 'light' ? t('浅色') : t('暗色')}
        </MenuLabel>
      ),
    })),
    onClick: async ({ key }) => {
      const next = key as Theme;
      applyTheme(next);
      try {
        await saveProfile({ theme: next });
      } catch (err) {
        if (err instanceof ApiError && err.status === 412) {
          await refreshProfile().catch(() => undefined);
          toast(t('设置已被修改，请刷新'), 'error');
          return;
        }
        toast(t('主题偏好保存失败，本次仅在本机生效'), 'error');
      }
    },
  };

  const displayName = profile.nickname?.trim() || session?.user.username || '';
  const username = session?.user.username ?? '';
  const userTooltip = username
    ? profile.nickname?.trim()
      ? `${displayName} (@${username})`
      : `@${username}`
    : displayName;
  const themeLabel = theme === 'system' ? t('跟随系统') : theme === 'light' ? t('浅色') : t('暗色');
  const userMenu: MenuProps = {
    items: [
      {
        key: 'name',
        label: (
          <span className="user-menu-id">
            <b>{displayName}</b>
            {profile.nickname?.trim() && <span className="muted">@{session?.user.username}</span>}
          </span>
        ),
        disabled: true,
      },
      { type: 'divider' },
      { key: 'settings', icon: <SettingsGlyph size={15} />, label: t('个人设置') },
      { key: 'logout', icon: <LogOut size={15} />, label: t('退出登录') },
    ],
    onClick: ({ key }) => {
      if (key === 'settings') navigate('/settings');
      if (key === 'logout') {
        signOut();
        navigate('/login', { replace: true });
      }
    },
  };

  const isAdmin = session?.user.role === 'admin';
  const userAvatar = (
    <Tooltip title={userTooltip}>
      <span>
        <Dropdown menu={userMenu} trigger={['click']} placement={rail ? 'topLeft' : 'bottomRight'}>
          <button
            type="button"
            className="user-avatar"
            aria-label={userTooltip}
          >
            <span className="avatar">
              {profile.avatar ? (
                <img src={profile.avatar} alt={displayName} />
              ) : (
                displayName.slice(0, 1).toUpperCase()
              )}
            </span>
          </button>
        </Dropdown>
      </span>
    </Tooltip>
  );

  const sideToggle = (
    <Tooltip title={rail ? t('展开侧边栏') : t('收起侧边栏')}>
      <IconButton
        label={rail ? t('展开侧边栏') : t('收起侧边栏')}
        className="side-toggle"
        onClick={toggleSidebar}
      >
        {rail ? <PanelLeft size={18} /> : <PanelLeft size={18} style={{ transform: 'scaleX(-1)' }} />}
      </IconButton>
    </Tooltip>
  );

  const createMenu: MenuProps = {
    items: [
      { key: 'note', icon: <NotebookPen size={15} />, label: t('新建笔记') },
      ...(section === 'notes'
        ? [{ key: 'notebook', icon: <Notebook size={15} />, label: t('新建笔记本') }]
        : []),
    ],
    onClick: ({ key }) => {
      if (key === 'note') {
        requestNewNote({ dir: currentDir, shareId: section === 'shared' ? currentShare : undefined });
      }
      if (key === 'notebook') requestNewNotebook();
    },
  };

  return (
    <TaskCenterProvider>
      <div
        className="app-shell"
        style={{ '--side': `${sideWidth.width}px` } as CSSProperties}
      >
      <aside className={`sidebar${rail ? ' collapsed' : ''}`}>
        <div className="brand">
          <div className="brand-row">
            <div className="brand-mark">{uiLang === 'zh-CN' ? '云' : 'C'}</div>
            <div className="brand-name">{uiLang === 'zh-CN' ? '云笺' : 'CloudJian'}</div>
            {!rail && sideToggle}
            {!rail && userAvatar}
          </div>
          {rail && sideToggle}
        </div>

        <div className="side-tools">
          {rail ? (
            <Tooltip title={t('搜索笔记')}>
              <IconButton label={t('搜索笔记')} onClick={() => setSearchOpen(true)}>
                <Search size={15} />
              </IconButton>
            </Tooltip>
          ) : (
            <button type="button" className="side-search" onClick={() => setSearchOpen(true)}>
              <Search size={15} />
              <span>{t('搜索笔记')}</span>
              <span className="kbd">{IS_MAC_PLATFORM ? '⌘ K' : 'Ctrl K'}</span>
            </button>
          )}
          {showCreate && (
            <Tooltip title={t('新建')}>
              <span>
                <Dropdown menu={createMenu} trigger={['hover']} placement="bottomRight">
                  <IconButton label={t('新建')} className="side-plus">
                    <Plus size={15} />
                  </IconButton>
                </Dropdown>
              </span>
            </Tooltip>
          )}
        </div>

        <nav className="nav">
          <Tooltip title={rail ? t('笔记') : undefined}>
            <Link
              to="/notes"
              className={section === 'notes' && location.pathname === '/notes' && !location.search ? 'on' : ''}
              onClick={(event) => {
                if (!canNavigate()) event.preventDefault();
              }}
            >
              <FileText size={15} />
              <span className="nav-label">{t('笔记')}</span>
            </Link>
          </Tooltip>
          <Tooltip title={rail ? t('共享给我') : undefined}>
            <Link
              to="/shared"
              className={section === 'shared' ? 'on' : ''}
              onClick={(event) => {
                if (!canNavigate()) event.preventDefault();
              }}
            >
              <Share2 size={15} />
              <span className="nav-label">{t('共享给我')}</span>
            </Link>
          </Tooltip>
          <Tooltip title={rail ? t('双链图谱') : undefined}>
            <Link
              to={graphTo}
              className={section === 'graph' ? 'on' : ''}
              onClick={(event) => {
                if (!canNavigate()) event.preventDefault();
              }}
            >
              <Network size={15} />
              <span className="nav-label">{t('双链图谱')}</span>
            </Link>
          </Tooltip>
          {isAdmin && (
            <Tooltip title={rail ? t('管理后台') : undefined}>
              <Link
                to="/admin/users"
                className={section === 'admin' ? 'on' : ''}
                onClick={(event) => {
                  if (!canNavigate()) event.preventDefault();
                }}
              >
                <ShieldCheck size={15} />
                <span className="nav-label">{t('管理后台')}</span>
              </Link>
            </Tooltip>
          )}
        </nav>

        {section === 'admin' && <div className="nav-grp">{t('管理')}</div>}

        {section === 'notes' && <MineTree />}
        {section === 'shared' && <SharedTree />}
        {section === 'admin' && (
          <div className="tree">
            <Link className={`tree-node${location.pathname === '/admin/users' ? ' on' : ''}`} to="/admin/users">
              <span className="tree-caret" />
              <Users size={15} />
              <span className="tree-label">{t('用户管理')}</span>
            </Link>
            <Link className={`tree-node${location.pathname === '/admin/index' ? ' on' : ''}`} to="/admin/index">
              <span className="tree-caret" />
              <Database size={15} />
              <span className="tree-label">{t('索引重建')}</span>
            </Link>
          </div>
        )}

        {rail && <div className="side-user-rail">{userAvatar}</div>}
      </aside>

      <div
        className="pane-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('调整导航栏宽度')}
        onPointerDown={sideWidth.startDrag}
      />

      <div className={`main${hasList ? ' has-list' : ''}${hasSplitter ? ' has-splitter' : ''}`}>
        <header className="topbar">
          <span className="sp" />
          <div className="top-actions">
            <Tooltip
              title={t('界面语言：{lang}', { lang: LANG_LABEL[uiLang] })}
              open={langMenuOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  menu={langMenu}
                  trigger={['click']}
                  placement="bottomRight"
                  open={langMenuOpen}
                  onOpenChange={setLangMenuOpen}
                >
                  <button type="button" className="top-pref" aria-label={t('界面语言')}>
                    <Languages size={16} />
                    <span>{LANG_LABEL[uiLang]}</span>
                  </button>
                </Dropdown>
              </span>
            </Tooltip>
            <Tooltip title={t('主题')} open={themeMenuOpen ? false : undefined}>
              <span>
                <Dropdown
                  menu={themeMenu}
                  trigger={['click']}
                  placement="bottomRight"
                  open={themeMenuOpen}
                  onOpenChange={setThemeMenuOpen}
                >
                  <button type="button" className="top-pref" aria-label={t('切换主题')}>
                    <Contrast size={17} />
                    <span>{themeLabel}</span>
                  </button>
                </Dropdown>
              </span>
            </Tooltip>
            <span className="caption" style={{ marginLeft: 6 }}>
              {formatTime(Date.now(), uiLang)}
            </span>
          </div>
        </header>

        <Outlet />
      </div>

      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      </div>
    </TaskCenterProvider>
  );
}
