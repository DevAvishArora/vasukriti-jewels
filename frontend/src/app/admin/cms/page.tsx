'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, BookOpen, ChevronRight, ExternalLink, FileText, HelpCircle, Image as ImageIcon, Megaphone, Settings, Sparkles, type LucideIcon } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel, StatusChip } from '@/components/admin/kit';

interface ContentCount {
  active: number;
  draft: number;
}

type CountedModule = 'promotional-bar' | 'hero-section' | 'why-choose-us' | 'faq';

interface CmsItem {
  isActive?: boolean;
  isDraft?: boolean;
}

/** Published (active and not a draft) and draft items of one kind of content. */
const countItems = (items: CmsItem[]): ContentCount => ({
  active: items.filter((item) => item.isActive !== false && !item.isDraft).length,
  draft: items.filter((item) => item.isDraft).length,
});

/** The real numbers from the API; a section whose list cannot be read shows no number. */
function useContentCounts() {
  const [counts, setCounts] = useState<Partial<Record<CountedModule, ContentCount>>>({});
  useEffect(() => {
    let active = true;
    const load = async (module: CountedModule, url: string, pick: (data: unknown) => CmsItem[]) => {
      try {
        const response = await axiosInstance.get(url);
        if (active) setCounts((prev) => ({ ...prev, [module]: countItems(pick(response.data.data)) }));
      } catch {
        // Leave this section without a number rather than show a wrong one
      }
    };
    load('promotional-bar', '/cms/promotional-bar?limit=500', (d) => (d as { promotionalBars?: CmsItem[] }).promotionalBars ?? []);
    load('hero-section', '/cms/hero', (d) => (Array.isArray(d) ? d : []));
    load('why-choose-us', '/why-choose-us/admin', (d) => (Array.isArray(d) ? d : []));
    load('faq', '/cms/faq?limit=500', (d) => (d as { faqs?: CmsItem[] }).faqs ?? []);
    return () => {
      active = false;
    };
  }, []);
  return counts;
}

interface CmsModule {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href: string;
  stats?: ContentCount;
}

export default function CMSPage() {
  const counts = useContentCounts();
  const countedModules = Object.values(counts);
  const totals = countedModules.reduce((sum, c) => ({ active: sum.active + c.active, draft: sum.draft + c.draft }), { active: 0, draft: 0 });
  const loaded = countedModules.length > 0;

  const homeModules: CmsModule[] = [
    { id: 'promotional-bar', title: 'Promotional Bar', description: 'The announcement strip above the header.', icon: Megaphone, href: '/admin/cms/promotional-bar', stats: counts['promotional-bar'] },
    { id: 'hero-section', title: 'Hero Section', description: 'The banner at the top of the home page.', icon: ImageIcon, href: '/admin/cms/hero', stats: counts['hero-section'] },
    { id: 'why-choose-us', title: 'Why Choose Us', description: 'The short promises on the home page.', icon: Sparkles, href: '/admin/why-choose-us', stats: counts['why-choose-us'] },
    { id: 'brand-story', title: 'Brand Story', description: 'The image and words about the house.', icon: Award, href: '/admin/cms/brand-story' },
  ];
  const pageModules: CmsModule[] = [
    { id: 'about-us', title: 'About Us', description: 'The About page.', icon: BookOpen, href: '/admin/cms/about' },
    { id: 'faq', title: 'FAQ', description: 'Questions and answers on the FAQ page.', icon: HelpCircle, href: '/admin/cms/faq', stats: counts['faq'] },
    { id: 'static', title: 'Static Pages', description: 'Policies and other standing pages.', icon: FileText, href: '/admin/cms/static' },
  ];

  const moduleList = (modules: CmsModule[]) => (
    <ul>
      {modules.map((module) => {
        const Icon = module.icon;
        return (
          <li key={module.id}>
            <Link href={module.href} className="adm-card-row flex items-center gap-3 text-inherit no-underline hover:bg-[var(--adm-hover)]">
              <span className="adm-state-icon !mb-0 h-10 w-10 flex-shrink-0" aria-hidden="true">
                <Icon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-jade-800">{module.title}</span>
                <span className="block text-sm text-ink-muted">{module.description}</span>
              </span>
              {module.stats && (
                <span className="flex flex-wrap justify-end gap-1.5" data-testid={`cms-count-${module.id}`}>
                  <StatusChip tone="success">{module.stats.active} Active</StatusChip>
                  {module.stats.draft > 0 && <StatusChip tone="warning">{module.stats.draft} Draft</StatusChip>}
                </span>
              )}
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div>
      <PageHeader
        title="Content"
        description="Everything the shop says outside the catalogue. Pages show what is published; drafts stay hidden."
        actions={
          <Button variant="outline" asChild>
            <Link href="/" target="_blank" rel="noopener">
              <ExternalLink aria-hidden="true" />
              View the shop
            </Link>
          </Button>
        }
      />

      <div className="grid gap-5">
        <section className="adm-panel" aria-label="Content overview">
          <div className="adm-kpis lg:!grid-cols-3">
            <div className="adm-kpi">
              <p className="adm-kpi-label">Items</p>
              <p className="adm-kpi-value" data-testid="cms-total">
                {loaded ? totals.active + totals.draft : '—'}
              </p>
              <p className="adm-kpi-note">Promo bars, hero slides, features and FAQs</p>
            </div>
            <div className="adm-kpi">
              <p className="adm-kpi-label">Published</p>
              <p className="adm-kpi-value" data-testid="cms-published">
                {loaded ? totals.active : '—'}
              </p>
            </div>
            <div className="adm-kpi max-lg:col-span-2 max-lg:border-t max-lg:border-[var(--adm-line)]">
              <p className="adm-kpi-label">Drafts</p>
              <p className="adm-kpi-value" data-testid="cms-drafts">
                {loaded ? totals.draft : '—'}
              </p>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Home page" flush>
            {moduleList(homeModules)}
          </Panel>
          <Panel title="Pages" flush>
            {moduleList(pageModules)}
            <div className="adm-pagination">
              <span>Contact details, social links and SEO live in Settings.</span>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/admin/settings">
                  <Settings aria-hidden="true" />
                  Settings
                </Link>
              </Button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
