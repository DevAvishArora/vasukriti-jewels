'use client';

import { m, useReducedMotion } from 'framer-motion';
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
  const houseLines = codOffered ? ['Prices include GST', 'Cash on delivery across India'] : ['Prices include GST'];
  const messages = barData && !loading ? barData.messages.map((msg) => `${msg.icon ? msg.icon + ' ' : ''}${msg.text}`) : [];
  const type = barData?.design.type ?? 'static';
  const separator = <i aria-hidden="true" className="mx-4 inline-block h-1.5 w-1.5 shrink-0 rotate-45 bg-gilt-500 align-middle sm:mx-6" />;
  // What a non-ticker bar shows: every message for "static", the current one for "rotating"
  const shown = type === 'static' ? messages : type === 'rotating' && messages.length > 1 ? [messages[currentMessageIndex]] : messages.slice(0, 1);
  const lines = [...houseLines, ...shown];

  // A phone shows one line at a time (the whole bar on three lines pushed the page down): the
  // lines sit in a row that moves on to the next every 6 s, and holds while a finger, the pointer
  // or focus is on it. With reduced motion the line changes without sliding. Wider screens show
  // them all in a row.
  const [line, setLine] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || lines.length < 2 || type === 'ticker') return;
    const phone = globalThis.matchMedia?.('(max-width: 639.98px)');
    if (!phone?.matches) return;
    const timer = setInterval(() => setLine((current) => (current + 1) % lines.length), 6000);
    return () => clearInterval(timer);
  }, [held, lines.length, type]);
  const shownLine = line < lines.length ? line : 0;

  // The house colours whatever the CMS colour fields say: the owner's text stays, but emerald and
  // gold are the storefront's, so the bar always reads as part of it
  return (
    <div className="on-jade relative z-40 overflow-hidden bg-jade-900 text-gilt-300">
      <div className="relative px-4 py-2.5 text-center font-label text-xs uppercase tracking-[0.14em] sm:tracking-[0.2em]">
        {type !== 'ticker' || messages.length === 0 ? (
          <div
            className="overflow-hidden leading-relaxed"
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <div
              className="flex flex-wrap justify-center max-sm:flex-nowrap max-sm:justify-start motion-safe:transition-transform motion-safe:duration-700 motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)] sm:![transform:none]"
              style={{ transform: `translateX(-${shownLine * 100}%)` }}
            >
              {lines.map((text, index) => (
                <span
                  key={`${index}-${text}`}
                  className="max-sm:w-full max-sm:shrink-0 max-sm:truncate"
                >
                  {index > 0 && <span className="hidden sm:inline">{separator}</span>}
                  <span aria-live={type === 'rotating' && index === lines.length - 1 ? 'polite' : undefined}>{text}</span>
                </span>
              ))}
            </div>
          </div>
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
                  {[...houseLines, ...messages].map((msg, index) => (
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
