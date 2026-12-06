import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Box,
  Clock,
  Eraser,
  FileText,
  Film,
  Folder,
  FolderSync,
  PictureInPicture2,
  Settings,
} from 'lucide-react';
import { useAppStore, type NavSection } from '../state/use-app-store';
import { useI18n } from '../i18n/use-i18n';
import { WindowDropOverlay } from '../components/ui/file-drop-zone';
import brandLogo from '../assets/logo-white.png';
import { Button } from '../components/ui/primitives';
import { ConvertView } from '../features/convert/convert-view';
import { FolderView } from '../features/folder/folder-view';
import { PdfView } from '../features/pdf/pdf-view';
import { VideoFramesView } from '../features/video-frames/video-frames-view';
import { BackgroundView } from '../features/background/background-view';
import { Model3dView } from '../features/model3d/model3d-view';
import { WatcherView } from '../features/watcher/watcher-view';
import { HistoryView } from '../features/history/history-view';
import { SettingsView } from '../features/settings/settings-view';
import { FloatingDropView, MiniProgressView } from '../features/floating/floating-windows';

const NAV_ITEMS: Array<{ id: NavSection; labelKey: string; icon: typeof ArrowLeftRight }> = [
  { id: 'convert', labelKey: 'nav.convert', icon: ArrowLeftRight },
  { id: 'folder', labelKey: 'nav.folder', icon: Folder },
  { id: 'pdf', labelKey: 'nav.pdf', icon: FileText },
  { id: 'frames', labelKey: 'nav.frames', icon: Film },
  { id: 'background', labelKey: 'nav.background', icon: Eraser },
  { id: 'model3d', labelKey: 'nav.model3d', icon: Box },
  { id: 'watcher', labelKey: 'nav.watcher', icon: FolderSync },
  { id: 'history', labelKey: 'nav.history', icon: Clock },
  { id: 'settings', labelKey: 'nav.settings', icon: Settings },
];

export function AppShell() {
  const { locale, dir, t } = useI18n();
  const isDesktop = useAppStore((s) => s.isDesktop);
  const activeSection = useAppStore((s) => s.activeSection);
  const theme = useAppStore((s) => s.settings.theme);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const queueSectionDrop = useAppStore((s) => s.queueSectionDrop);
  const addPathsToQueue = useAppStore((s) => s.addPathsToQueue);
  const setFolderScan = useAppStore((s) => s.setFolderScan);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const unsubscribe = window.converterApi?.onIncomingContext?.((payload) => {
      if (payload.action === 'folder') {
        setFolderScan(payload.scan);
        setActiveSection('folder');
      } else {
        setActiveSection('convert');
        void addPathsToQueue(payload.scan.items.map((item) => item.filePath));
      }
    });
    return unsubscribe;
  }, [addPathsToQueue, setFolderScan, setActiveSection]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  useEffect(() => {
    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldDark);
    };
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [theme]);

  const hashRoute = typeof window !== 'undefined' ? window.location.hash : '';
  if (hashRoute === '#/floating') {
    return <FloatingDropView />;
  }
  if (hashRoute === '#/mini-progress') {
    return <MiniProgressView />;
  }

  const handleGlobalDrop = (paths: string[]) => {
    queueSectionDrop(activeSection, paths);
  };

  return (
    <WindowDropOverlay onDropPaths={handleGlobalDrop} label={t('states.emptyTitle')}>
      <div className="h-full w-full flex bg-[var(--color-background)] text-[var(--color-text)]">
        {/* Clean Apple-quiet Sidebar */}
        <aside className="w-[var(--sidebar-width)] shrink-0 bg-[var(--color-surface)] border-e border-[var(--color-border)] flex flex-col">
          <div className="relative flex h-[var(--topbar-height)] items-center justify-center border-b border-[var(--color-border)] px-4">
            <img
              src={brandLogo}
              alt={t('app.name')}
              draggable={false}
              className="app-brand-logo h-10 w-auto select-none translate-x-2"
            />
            {isDesktop ? (
              <div className="absolute inset-y-0 end-0 flex items-center pe-2">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('actions.openFloating')}
                  onClick={() => void window.converterApi?.toggleFloating()}
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </Button>
              </div>
            ) : null}
          </div>

          <nav aria-label={t('app.name')} className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[14px] rounded-[var(--radius-control)] transition-colors duration-150 cursor-pointer text-start ${
                    active
                      ? 'bg-[var(--color-accent-subtle)] text-[var(--color-accent)] font-medium'
                      : 'text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </nav>

        </aside>

        {/* Main Active Workspace */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {!isDesktop ? (
            <div className="px-4 py-2 bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[12px] text-[var(--color-text-secondary)]">
              {t('app.desktopOnlyHint')}
            </div>
          ) : null}

          <div className="flex-1 min-h-0 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeSection}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="h-full w-full"
              >
                {activeSection === 'convert' ? <ConvertView /> : null}
                {activeSection === 'folder' ? <FolderView /> : null}
                {activeSection === 'pdf' ? <PdfView /> : null}
                {activeSection === 'frames' ? <VideoFramesView /> : null}
                {activeSection === 'background' ? <BackgroundView /> : null}
                {activeSection === 'model3d' ? <Model3dView /> : null}
                {activeSection === 'watcher' ? <WatcherView /> : null}
                {activeSection === 'history' ? <HistoryView /> : null}
                {activeSection === 'settings' ? <SettingsView /> : null}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </WindowDropOverlay>
  );
}
