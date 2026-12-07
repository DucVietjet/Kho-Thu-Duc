'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

function readOAuthParams() {
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const error =
    searchParams.get('error') ||
    hashParams.get('error') ||
    searchParams.get('error_code') ||
    hashParams.get('error_code');
  const errorDescription =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    '';
  const code = searchParams.get('code');

  return { error, errorDescription, code };
}

export default function AuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;

    const finishOAuth = async () => {
      if (!isSupabaseConfigured()) {
        if (active) router.replace('/login');
        return;
      }

      const { error: oauthUrlError, errorDescription, code } = readOAuthParams();
      if (oauthUrlError) {
        const detail = errorDescription || oauthUrlError;
        if (active) {
          router.replace(`/login?error=oauth_failed&detail=${encodeURIComponent(detail)}`);
        }
        return;
      }

      try {
        const supabase = createClient();

        // createBrowserClient (detectSessionInUrl: true) tự động xử lý ?code=... hoặc #access_token=... khi khởi tạo.
        // Chờ getSession() hoàn tất trước để tránh gọi exchangeCodeForSession lần 2 làm mất PKCE code_verifier.
        const { data: initialData, error: initialErr } = await supabase.auth.getSession();
        if (initialData.session) {
          if (active) router.replace('/');
          return;
        }

        let exchangeErrorMsg = initialErr?.message || '';

        if (code) {
          const { data: exchangedData, error: exchangeErr } =
            await supabase.auth.exchangeCodeForSession(code);
          if (!exchangeErr && exchangedData?.session) {
            if (active) router.replace('/');
            return;
          }
          if (exchangeErr) {
            exchangeErrorMsg = exchangeErr.message || exchangeErrorMsg;
          }

          // Kiểm tra lại session đề phòng React StrictMode chạy 2 lần song song
          const { data: retryData } = await supabase.auth.getSession();
          if (retryData.session) {
            if (active) router.replace('/');
            return;
          }
        }

        const detailQuery = exchangeErrorMsg
          ? `&detail=${encodeURIComponent(exchangeErrorMsg)}`
          : '';
        if (active) router.replace(`/login?error=oauth_failed${detailQuery}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        const detailQuery = msg ? `&detail=${encodeURIComponent(msg)}` : '';
        if (active) router.replace(`/login?error=oauth_failed${detailQuery}`);
      }
    };

    void finishOAuth();
    return () => {
      active = false;
    };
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
