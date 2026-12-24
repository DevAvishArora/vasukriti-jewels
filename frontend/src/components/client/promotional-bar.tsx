'use client';

import { m, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useState, useEffect } from 'react';
import axiosInstance from '@/lib/axios-instance';
import { promoBarFrom } from '@/lib/storefront-payloads';

interface Message {
  text: string;
  link: string;
  icon: string;
}

export interface PromotionalBarData {
  messages: Message[];
  design: {
    type: 'sliding' | 'rotating' | 'static' | 'ticker';
    backgroundColor: string;
    textColor: string;
    fontSize: string;
    animation: {
      speed: number;
      direction: 'left' | 'right' | 'up' | 'down';
    };
  };
  isActive: boolean;
}

interface PromotionalBarProps {
  /**
   * The active bar as the server read it: null when there is none, undefined when the server
   * could not read it (it loads here).
   */
  readonly initialData?: PromotionalBarData | null;
  /** Whether cash on delivery is offered (admin Settings); undefined when it is not known. */
  readonly codOffered?: boolean;
}

export default function PromotionalBar({ initialData, codOffered }: PromotionalBarProps) {
  const [barData, setBarData] = useState<PromotionalBarData | null>(initialData ?? null);
  const [loading, setLoading] = useState(initialData === undefined);
  const [currentMessageIndex, setCurrentMessageIndex] = useState(0);
  // With reduced motion every animation jumps to its end (MotionProvider): the ticker would
  // jump 1000 px and leave the bar empty, so it stands still instead
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (initialData !== undefined) return;
    const fetchPromotionalBar = async () => {
      try {
        const response = await axiosInstance.get('/cms/promotional-bar/active');
        const bar = promoBarFrom<PromotionalBarData>(response.data);
        if (bar) setBarData(bar);
      } catch (error) {
        console.error('Error fetching promotional bar:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchPromotionalBar();
  }, [initialData]);

  // Rotating message interval
  useEffect(() => {
    if (!barData || barData.design.type !== 'rotating') return;

    const interval = setInterval(() => {
      setCurrentMessageIndex((prev) => (prev + 1) % barData.messages.length);
    }, (barData.design.animation.speed || 5) * 1000);

    return () => clearInterval(interval);
  }, [barData]);

  // The house line always leads the bar: prices include GST (owner decision) and, when admin
  // Settings offer it, cash on delivery. The CMS messages follow it. The bar stays in the page and
  // scrolls away with it (it used to unmount after 50px, which pulled the page up by its height)
  const houseLine = codOffered ? 'Prices include GST · Cash on delivery across India' : 'Prices include GST';
  const messages = barData && !loading ? barData.messages.map((msg) => `${msg.icon ? msg.icon + ' ' : ''}${msg.text}`) : [];
  const type = barData?.design.type ?? 'static';
  const separator = <i aria-hidden="true" className="mx-4 inline-block h-1.5 w-1.5 shrink-0 rotate-45 bg-gilt-500 align-middle sm:mx-6" />;

  // The house colours whatever the CMS colour fields say: the owner's text stays, but emerald and
  // gold are the storefront's, so the bar always reads as part of it
  return (
    <div className="on-jade relative z-40 overflow-hidden bg-jade-900 text-gilt-300">
      <div className="relative px-4 py-2.5 text-center font-label text-[0.6875rem] uppercase tracking-[0.2em] sm:text-xs">
        {messages.length === 0 || type === 'static' || messages.length === 1 ? (
          <p className="leading-relaxed">
            <span>{houseLine}</span>
            {messages.slice(0, type === 'static' ? undefined : 1).map((msg, index) => (
              <span key={index}>
                {separator}
                <span>{msg}</span>
              </span>
            ))}
          </p>
        ) : type === 'rotating' ? (
          <p className="leading-relaxed">
            <span>{houseLine}</span>
            {separator}
            <m.span
              key={currentMessageIndex}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              aria-live="polite"
            >
              {messages[currentMessageIndex]}
            </m.span>
          </p>
        ) : (
          <div className="overflow-hidden">
            <m.div
              className="flex w-max whitespace-nowrap"
              animate={
                reduceMotion
                  ? undefined
                  : { x: barData?.design.animation.direction === 'right' ? ['-33.333%', '0%'] : ['0%', '-33.333%'] }
              }
              transition={{ duration: barData?.design.animation.speed || 30, repeat: Infinity, ease: 'linear' }}
            >
              {[0, 1, 2].map((copy) => (
                <span key={copy} className="flex items-center" aria-hidden={copy > 0 ? true : undefined}>
                  {[houseLine, ...messages].map((msg, index) => (
                    <span key={index} className="flex items-center">
                      <span className="mx-2">{msg}</span>
                      {separator}
                    </span>
                  ))}
                </span>
              ))}
            </m.div>
          </div>
        )}
      </div>
    </div>
  );
}
