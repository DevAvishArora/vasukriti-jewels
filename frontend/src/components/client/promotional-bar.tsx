'use client';

import { m, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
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
}

export default function PromotionalBar({ initialData }: PromotionalBarProps) {
  const [isVisible, setIsVisible] = useState(true);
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

  // The bar stays in the page and scrolls away with it. It used to unmount after 50px of
  // scrolling, which pulled the whole page up by its height and could flip back and forth
  if (loading || !barData || !isVisible) return null;

  const messages = barData.messages.map(msg => 
    `${msg.icon ? msg.icon + ' ' : ''}${msg.text}`
  );

  return (
    <m.div
      // A bar that came with the page is there from the first paint; one loaded later slides in
      initial={initialData === undefined ? { y: -100 } : false}
      animate={{ y: 0 }}
      exit={{ y: -100 }}
      transition={{ duration: 0.5, ease: [0.4, 0, 0.2, 1] }}
      className="sticky top-0 z-40 overflow-hidden"
    >
      <div 
        className="relative py-2.5"
        style={{ 
          backgroundColor: barData.design.backgroundColor,
          color: barData.design.textColor,
        }}
      >
        <div className="relative flex items-center justify-center px-4">
          <div className="flex-1 overflow-hidden">
            {barData.design.type === 'static' ? (
              <div className="text-center">
                <span 
                  className="font-medium tracking-wide"
                  style={{ fontSize: barData.design.fontSize }}
                >
                  {messages[0]}
                </span>
              </div>
            ) : barData.design.type === 'rotating' ? (
              <m.div
                key={currentMessageIndex}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.5 }}
                className="text-center"
              >
                <span 
                  className="font-medium tracking-wide"
                  style={{ fontSize: barData.design.fontSize }}
                >
                  {messages[currentMessageIndex]}
                </span>
              </m.div>
            ) : (
              <m.div
                className="flex whitespace-nowrap"
                animate={
                  reduceMotion
                    ? undefined
                    : { x: barData.design.animation.direction === 'right' ? [0, 1000] : [0, -1000] }
                }
                transition={{
                  duration: barData.design.animation.speed || 30,
                  repeat: Infinity,
                  ease: 'linear',
                }}
              >
                {[...messages, ...messages, ...messages].map((msg, index) => (
                  <span
                    key={index}
                    className="mx-8 font-medium tracking-wide"
                    style={{ fontSize: barData.design.fontSize }}
                  >
                    {msg}
                  </span>
                ))}
              </m.div>
            )}
          </div>
        </div>

        <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
      </div>
    </m.div>
  );
}
