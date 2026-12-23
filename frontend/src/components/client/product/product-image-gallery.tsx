'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { m, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ProductImageGalleryProps {
  readonly images: string[];
  readonly productName: string;
}

export function ProductImageGallery({ images, productName }: ProductImageGalleryProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  const closeZoomRef = useRef<HTMLButtonElement>(null);

  // The zoom view is a modal: Escape closes it and focus moves into it
  useEffect(() => {
    if (!isZoomed) return;
    closeZoomRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsZoomed(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isZoomed]);

  const goToPrevious = () => {
    setCurrentIndex((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  };

  const goToNext = () => {
    setCurrentIndex((prev) => (prev === images.length - 1 ? 0 : prev + 1));
  };

  const handleThumbnailClick = (index: number) => {
    setCurrentIndex(index);
  };

  return (
    <div className="space-y-4">
      {/* Main Image */}
      <div className="relative aspect-square bg-gray-50 rounded-2xl overflow-hidden group">
        {/* initial={false}: the first image is painted as the server sent it (it is the page's
            largest image); only a change of image fades */}
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={currentIndex}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="relative w-full h-full"
          >
            <Image
              src={images[currentIndex] || '/placeholder-product.jpg'}
              loader={loaderFor(images[currentIndex])}
              alt={`${productName} - Image ${currentIndex + 1}`}
              fill
              className="object-contain p-4"
              // Full width on phones, half of the page from the two-column layout up
              sizes="(max-width: 1023px) 100vw, 50vw"
              preload={currentIndex === 0}
            />
          </m.div>
        </AnimatePresence>

        {/* Navigation Arrows */}
        {images.length > 1 && (
          <>
            <button
              onClick={goToPrevious}
              className="absolute left-4 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white p-2 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="Previous image"
            >
              <ChevronLeft className="h-5 w-5 text-gray-900" />
            </button>
            <button
              onClick={goToNext}
              className="absolute right-4 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white p-2 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="Next image"
            >
              <ChevronRight className="h-5 w-5 text-gray-900" />
            </button>
          </>
        )}

        {/* Zoom Button */}
        <button
          onClick={() => setIsZoomed(true)}
          className="absolute bottom-4 right-4 bg-white/90 hover:bg-white p-2 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
          aria-label="Zoom image"
        >
          <Expand className="h-5 w-5 text-gray-900" />
        </button>

        {/* Image Counter */}
        {images.length > 1 && (
          <div className="absolute bottom-4 left-4 bg-black/60 text-white text-sm px-3 py-1 rounded-full">
            {currentIndex + 1} / {images.length}
          </div>
        )}
      </div>

      {/* Thumbnail Grid */}
      {images.length > 1 && (
        <div className="grid grid-cols-5 gap-2">
          {images.map((image, index) => (
            <button
              key={`${image}-${index}`}
              onClick={() => handleThumbnailClick(index)}
              className={`relative aspect-square bg-gray-50 rounded-lg overflow-hidden border-2 transition-all ${
                index === currentIndex
                  ? 'border-amber-600 ring-2 ring-amber-600/20'
                  : 'border-transparent hover:border-gray-300'
              }`}
            >
              <Image
                src={image || '/placeholder-product.jpg'}
                loader={loaderFor(image)}
                alt={`${productName} thumbnail ${index + 1}`}
                fill
                className="object-contain p-1"
              />
            </button>
          ))}
        </div>
      )}

      {/* Fullscreen Zoom Modal */}
      <AnimatePresence>
        {isZoomed && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label={`${productName}, enlarged`}
            className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
            onClick={() => setIsZoomed(false)}
          >
            <Button
              ref={closeZoomRef}
              variant="ghost"
              size="icon"
              aria-label="Close enlarged image"
              className="absolute top-4 right-4 text-white hover:bg-white/10"
              onClick={() => setIsZoomed(false)}
            >
              <X className="h-6 w-6" />
            </Button>

            <div className="relative w-full h-full max-w-6xl max-h-screen">
              <Image
                src={images[currentIndex] || '/placeholder-product.jpg'}
                loader={loaderFor(images[currentIndex])}
                alt={`${productName} - Zoomed`}
                fill
                className="object-contain"
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous enlarged image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevious();
                  }}
                  className="absolute left-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 p-3 rounded-full text-white"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Next enlarged image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToNext();
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 p-3 rounded-full text-white"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
