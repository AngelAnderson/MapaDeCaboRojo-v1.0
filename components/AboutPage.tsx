
import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

interface AboutPageProps {
  isOpen: boolean;
  onClose: () => void;
}

const AboutPage: React.FC<AboutPageProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[5000] bg-canvas flex flex-col font-sans transition-colors duration-300 animate-fade-in">
      
      {/* Admin-Style Header */}
      <header className="bg-canvas border-b border-line p-4 flex justify-between items-center shadow-sm z-20 shrink-0 h-16">
          <div className="flex items-center gap-3">
              <div className="bg-brand-600 w-8 h-8 rounded-lg flex items-center justify-center shadow-lg shadow-brand-600/20 text-white">
                  <i className="fa-solid fa-circle-info text-sm"></i>
              </div>
              <div>
                <h1 className="font-black text-lg tracking-tight text-ink leading-none">{t('about_title')}</h1>
                <p className="text-[10px] font-bold text-ink-muted uppercase tracking-wide">{t('about_subtitle')}</p>
              </div>
          </div>
          <button 
            onClick={onClose} 
            className="w-9 h-9 rounded-full bg-paper-2 text-ink-muted hover:bg-line flex items-center justify-center border border-line transition-colors"
            aria-label={t('close')}
          >
              <i className="fa-solid fa-xmark text-lg"></i>
          </button>
      </header>

      {/* Scrollable Content */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8">
        <div className="max-w-2xl mx-auto space-y-8 pb-12 animate-slide-up">
            

            {/* Mission */}
            <section className="space-y-4 px-2">
                <h3 className="text-xl font-bold text-ink flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center text-purple-600 dark:text-purple-400 text-sm">
                        <i className="fa-solid fa-bullseye"></i>
                    </div>
                    {t('about_mission_title')}
                </h3>
                <p className="text-ink-soft leading-relaxed pl-11">
                    {t('about_mission_desc')}
                </p>
            </section>

            {/* Features Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-amber-50 dark:bg-amber-900/10 p-6 rounded-2xl border border-amber-100 dark:border-amber-800/50 hover:border-amber-300 transition-colors">
                    <i className="fa-solid fa-wifi text-3xl text-amber-500 mb-4"></i>
                    <h4 className="font-bold text-lg text-amber-900 dark:text-amber-100 mb-2">{t('about_signal_saver')}</h4>
                    <p className="text-sm text-amber-800 dark:text-amber-300/80 leading-relaxed">{t('about_signal_saver_desc')}</p>
                </div>
                <div className="bg-blue-50 dark:bg-blue-900/10 p-6 rounded-2xl border border-blue-100 dark:border-blue-800/50 hover:border-blue-300 transition-colors">
                    <i className="fa-solid fa-shield-halved text-3xl text-blue-500 mb-4"></i>
                    <h4 className="font-bold text-lg text-blue-900 dark:text-blue-100 mb-2">{t('about_privacy')}</h4>
                    <p className="text-sm text-blue-800 dark:text-blue-300/80 leading-relaxed">{t('about_privacy_desc')}</p>
                </div>
            </div>

            {/* Footer */}
            <div className="text-center pt-12 border-t border-line dark:border-slate-800">
                <p className="text-ink-muted text-xs font-bold uppercase tracking-widest mb-6">{t('about_community_built')}</p>
                <div className="flex justify-center gap-6 text-3xl text-ink-muted dark:text-ink">
                    <i className="fa-brands fa-react hover:text-blue-400 transition-colors"></i>
                    <i className="fa-brands fa-node-js hover:text-green-500 transition-colors"></i>
                    <i className="fa-solid fa-leaf hover:text-green-400 transition-colors"></i>
                </div>
                <p className="mt-6 text-[10px] text-ink-muted font-mono">v2.0.0 • Cabo Rojo, PR</p>
            </div>
        </div>
      </main>
    </div>
  );
};

export default AboutPage;
