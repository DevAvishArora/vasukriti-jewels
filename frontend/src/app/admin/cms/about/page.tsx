'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PageSkeleton } from '@/components/admin/kit';

/** The About page is edited with the other static pages: open it there. */
export default function AboutUsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/cms/static?page=about');
  }, [router]);

  return <PageSkeleton label="Opening the About page" />;
}
