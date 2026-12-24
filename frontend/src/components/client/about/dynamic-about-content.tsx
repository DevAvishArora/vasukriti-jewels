'use client';

import Image from 'next/image';
import { Sparkles, Heart, Award, Users, ArrowRight, TrendingUp, Shield } from 'lucide-react';
import { StaggerContainer, StaggerItem } from '@/components/transitions';

interface DesignOptions {
  style?: 'default' | 'gradient' | 'bordered' | 'minimal' | 'bold';
  alignment?: 'left' | 'center' | 'right';
  size?: 'small' | 'medium' | 'large';
  color?: 'blue' | 'purple' | 'gold' | 'rose' | 'emerald';
}

interface LayoutOptions {
  imagePosition?: 'left' | 'right' | 'top' | 'bottom';
}

interface ContentBlock {
  type: 'text' | 'heading' | 'paragraph' | 'image' | 'list' | 'stats' | 'quote' | 'image-text';
  content: any;
  order: number;
  design?: DesignOptions;
  layout?: LayoutOptions;
}

interface PageContent {
  page: string;
  title: string;
  subtitle?: string;
  sections: ContentBlock[];
  isActive: boolean;
}

interface DynamicAboutContentProps {
  content: PageContent | null;
}

export default function DynamicAboutContent({ content }: DynamicAboutContentProps) {
  if (!content) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="font-display font-normal text-jade-800 text-4xl mb-4">About Us</h1>
          <p className="text-ink-muted">Content is currently being updated.</p>
        </div>
      </div>
    );
  }

  // Helper functions for design customization
  const getAlignmentClass = (alignment?: string) => {
    switch (alignment) {
      case 'center': return 'text-center mx-auto';
      case 'right': return 'text-right ml-auto';
      default: return 'text-left';
    }
  };

  const getSizeClass = (size?: string, type?: string) => {
    if (type === 'heading') {
      switch (size) {
        case 'small': return 'text-2xl md:text-3xl';
        case 'large': return 'text-4xl md:text-5xl';
        default: return 'text-3xl md:text-4xl';
      }
    }
    if (type === 'paragraph') {
      switch (size) {
        case 'small': return 'text-sm';
        case 'large': return 'text-lg md:text-xl';
        default: return 'text-base';
      }
    }
    return '';
  };

  // The CMS offers colour choices for a block's style; the storefront renders every one of them in
  // the house palette (a soft ivory panel, or gold hairlines above and below), so CMS content
  // always reads as part of the site
  const getStyleClass = (style?: string, _color?: string) => {
    switch (style) {
      case 'gradient':
        return 'bg-ivory-deep p-6';
      case 'bordered':
        return 'border-y border-gilt-500/60 py-5';
      case 'minimal':
        return 'opacity-80';
      case 'bold':
        return 'font-medium';
      default:
        return '';
    }
  };

  const getColorClass = (color?: string) => {
    switch (color) {
      case 'blue': return 'text-jade-700';
      case 'purple': return 'text-jade-700';
      case 'gold': return 'text-gilt-700';
      case 'rose': return 'text-ruby';
      case 'emerald': return 'text-jade-700';
      default: return 'text-jade-800';
    }
  };

  const renderSection = (section: ContentBlock) => {
    const design = section.design || {};
    const layout = section.layout || {};

    switch (section.type) {
      case 'heading':
        return (
          <div key={section.order} className={`mb-6 ${getAlignmentClass(design.alignment)} ${getStyleClass(design.style, design.color)}`}>
            <h2 className={`${getSizeClass(design.size, 'heading')}  tracking-wide ${design.style === 'bold' ? 'font-medium' : ''} ${getColorClass(design.color)} mb-0`}>
              {section.content}
            </h2>
          </div>
        );

      case 'paragraph':
        return (
          <div key={section.order} className={`mb-4 ${getAlignmentClass(design.alignment)} ${getStyleClass(design.style, design.color)}`}>
            <p className={`${getSizeClass(design.size, 'paragraph')} text-ink leading-relaxed`}>
              {section.content}
            </p>
          </div>
        );

      case 'image-text':
        const isImageLeft = layout.imagePosition === 'left' || !layout.imagePosition;
        const isImageRight = layout.imagePosition === 'right';
        const isImageTop = layout.imagePosition === 'top';
        const isImageBottom = layout.imagePosition === 'bottom';

        return (
          <div key={section.order} className={`my-12 ${getStyleClass(design.style, design.color)}`}>
            <div className={`grid gap-8 ${isImageTop || isImageBottom ? 'grid-cols-1' : 'md:grid-cols-2'} items-center`}>
              {(isImageTop || isImageLeft) && section.content.image && (
                <div className="sf-arch-frame relative h-72 md:h-[420px]"><div className="sf-arch relative h-full">
                  <Image
                    src={section.content.image}
                    alt={section.content.imageAlt || 'Content image'}
                    fill
                    className="object-cover"
                  />
                </div></div>
              )}
              <div className={getAlignmentClass(design.alignment)}>
                {section.content.title && (
                  <h3 className={`${getSizeClass(design.size, 'heading')}  tracking-wide ${getColorClass(design.color)} mb-4`}>
                    {section.content.title}
                  </h3>
                )}
                <div className="text-ink-muted leading-relaxed space-y-3">
                  {section.content.text}
                </div>
              </div>
              {(isImageBottom || isImageRight) && section.content.image && (
                <div className="sf-arch-frame relative h-72 md:h-[420px]"><div className="sf-arch relative h-full">
                  <Image
                    src={section.content.image}
                    alt={section.content.imageAlt || 'Content image'}
                    fill
                    className="object-cover"
                  />
                </div></div>
              )}
            </div>
          </div>
        );

      case 'quote':
        return (
          <blockquote key={section.order} className={`my-8 ${getStyleClass(design.style, design.color)} ${design.style !== 'bordered' ? 'border-y border-gilt-500/60 py-6 text-center font-display' : ''} italic`}>
            <p className={`${getSizeClass(design.size, 'paragraph') || 'text-xl'} text-ink mb-2 ${getAlignmentClass(design.alignment)}`}>
              &ldquo;{section.content.text}&rdquo;
            </p>
            {section.content.author && (
              <footer className={`text-ink-muted text-sm ${getAlignmentClass(design.alignment)}`}>— {section.content.author}</footer>
            )}
          </blockquote>
        );

      case 'list':
        if (Array.isArray(section.content.items)) {
          // Check if items are objects (with title/description) or strings
          const firstItem = section.content.items[0];
          if (typeof firstItem === 'object' && firstItem.title) {
            // Structured list with icons
            return (
              <StaggerContainer key={section.order} className={`grid md:grid-cols-2 lg:grid-cols-3 gap-8 my-12 ${getAlignmentClass(design.alignment)}`}>
                {section.content.items.map((item: any, index: number) => (
                  <StaggerItem key={index}>
                    <div className={`bg-paper p-6 ${design.style === 'bordered' ? 'border' : 'border'} border-rule hover:border-jade-800 transition-colors ${getStyleClass(design.style, design.color)}`}>
                      <div className={`w-12 h-12 rounded-full border border-gilt-500 bg-jade-800 flex items-center justify-center mb-4`}>
                        {item.icon === 'shield' && <Shield className="h-6 w-6 text-white" strokeWidth={1.5} />}
                        {item.icon === 'award' && <Award className="h-6 w-6 text-white" strokeWidth={1.5} />}
                        {item.icon === 'users' && <Users className="h-6 w-6 text-white" strokeWidth={1.5} />}
                        {item.icon === 'heart' && <Heart className="h-6 w-6 text-white" strokeWidth={1.5} />}
                        {item.icon === 'sparkles' && <Sparkles className="h-6 w-6 text-white" strokeWidth={1.5} />}
                        {!item.icon && <Award className="h-6 w-6 text-white" strokeWidth={1.5} />}
                      </div>
                      <h3 className={`text-lg  uppercase tracking-wider ${getColorClass(design.color) || 'text-ink'} mb-2 ${getSizeClass(design.size)}`}>
                        {item.title}
                      </h3>
                      <p className="text-ink-muted text-sm">
                        {item.description}
                      </p>
                    </div>
                  </StaggerItem>
                ))}
              </StaggerContainer>
            );
          } else {
            // Simple bullet list
            return (
              <ul key={section.order} className={`space-y-3 mb-8 ${getStyleClass(design.style, design.color)}`}>
                {section.content.items.map((item: string, index: number) => (
                  <li key={index} className={`flex items-start gap-3 text-ink-muted ${getAlignmentClass(design.alignment)}`}>
                    <ArrowRight className={`h-5 w-5 ${getColorClass(design.color)} mt-0.5 flex-shrink-0`} />
                    <span className="">{item}</span>
                  </li>
                ))}
              </ul>
            );
          }
        }
        return null;

      case 'stats':
        if (section.content.items && Array.isArray(section.content.items)) {
          return (
            <StaggerContainer key={section.order} className={`grid grid-cols-2 md:grid-cols-4 gap-8 my-12 ${getStyleClass(design.style, design.color)}`}>
              {section.content.items.map((stat: any, index: number) => (
                <StaggerItem key={index}>
                  <div className={`text-center ${design.style === 'bordered' ? 'border border-rule p-4' : ''}`}>
                    <div className={`text-4xl md:text-5xl  ${getColorClass(design.color)} mb-2 ${getSizeClass(design.size)}`}>
                      {stat.value}
                    </div>
                    <div className="text-sm text-ink-muted uppercase tracking-wider">
                      {stat.label}
                    </div>
                  </div>
                </StaggerItem>
              ))}
            </StaggerContainer>
          );
        }
        return null;

      default:
        return null;
    }
  };

  return (
    <div>
      <section className="mx-auto max-w-3xl px-6 pb-6 pt-14 text-center lg:pt-20">
        <div aria-hidden="true" className="sf-hero-arch mx-auto mb-8 h-28 w-20 rounded-t-full border border-gilt-500 p-1.5">
          <div className="h-full rounded-t-full bg-jade-800" />
        </div>
        <h1 className="sf-page-title">{content.title}</h1>
        <div className="sf-ornament mt-5" aria-hidden="true">
          <i />
        </div>
        {content.subtitle && <p className="mx-auto mt-5 max-w-xl text-lg text-ink-muted">{content.subtitle}</p>}
      </section>

      <section className="px-6 pb-20 pt-8 lg:pb-28">
        <div className="sf-prose mx-auto max-w-[68ch]">
          {content.sections && Array.isArray(content.sections) && content.sections.length > 0 ? (
            content.sections
              .filter((section: any) => section.isVisible !== false)
              .sort((a, b) => a.order - b.order)
              .map((section) => renderSection(section))
          ) : (
            <p className="text-center text-ink-muted">No content available</p>
          )}
        </div>
      </section>
    </div>
  );
}
