'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

export default function AuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    const finishOAuth = async () => {
      if (!isSupabaseConfigured()) {
        router.replace('/login');
        return;
      }

      const supabase = createClient();
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (!error) {
          router.replace('/');
          return;
        }
      } else {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          router.replace('/');
          return;
        }
      }

      router.replace('/login?error=oauth_failed');
    };

    finishOAuth();
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-slate-900 text-sm font-medium">
      <div className="bg-white border border-[#99E2F3] rounded-xl px-5 py-4 flex items-center gap-3 shadow-xs">
        <span className="w-3 h-3 rounded-full bg-[#31C3E3] animate-pulse" aria-hidden="true" />
        <span>Đang xác thực đăng nhập Google OAuth...</span>
      </div>
    </div>
  );
}
