'use client';

import { useState, useSyncExternalStore } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { Layers, AlertCircle } from 'lucide-react';

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  oauth_failed:
    'Đăng nhập Google thất bại hoặc đã bị hủy. Vui lòng thử lại.',
  inactive:
    'Tài khoản của bạn hiện đang bị khóa. Vui lòng liên hệ Trưởng chi nhánh để mở lại.',
};

const emptySubscribe = () => () => {};

function getUrlLoginError(): { message: string; detail?: string } | null {
  const params = new URLSearchParams(window.location.search);
  const errorCode = params.get('error')?.trim();
  if (!errorCode) return null;
  const rawDetail = params.get('detail')?.trim() || '';
  const lowerDetail = rawDetail.toLowerCase();

  let hint = '';
  if (lowerDetail.includes('access_denied')) {
    hint =
      'Tài khoản Google chưa được cấp quyền Test User trên Google Cloud Console (nếu app đang ở chế độ Testing) hoặc người dùng đã bấm Hủy.';
  } else if (lowerDetail.includes('database error saving new user')) {
    hint =
      'Lỗi Trigger cơ sở dữ liệu khi tạo user mới — vui lòng chạy lại supabase/schema.sql trong Supabase SQL Editor.';
  } else if (lowerDetail.includes('code verifier') || lowerDetail.includes('invalid grant')) {
    hint = 'Phiên xác thực PKCE đã hết hạn hoặc bị đổi trình duyệt/tab. Vui lòng bấm Đăng nhập lại.';
  } else if (lowerDetail.includes('redirect')) {
    hint = 'URL chuyển hướng chưa khớp cấu hình Redirect URLs trên Supabase Auth.';
  }

  const baseMessage =
    LOGIN_ERROR_MESSAGES[errorCode] ||
    'Không thể hoàn tất đăng nhập. Vui lòng thử lại.';

  return {
    message: hint ? `${baseMessage} (${hint})` : baseMessage,
    detail: rawDetail || undefined,
  };
}

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null | undefined>(undefined);
  const urlError = useSyncExternalStore(
    emptySubscribe,
    getUrlLoginError,
    () => null
  );
  const errorMessage = actionError === undefined ? urlError?.message ?? null : actionError;
  const errorDetail = actionError === undefined ? urlError?.detail : undefined;
  const configured = isSupabaseConfigured();

  const handleGoogleOAuth = async () => {
    setActionError(null);
    if (!configured) {
      setActionError('Hệ thống chưa được cấu hình kết nối Supabase. Vui lòng kiểm tra biến môi trường.');
      return;
    }
    setLoading(true);
    let navigating = false;
    try {
      const supabase = createClient();
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
      const { data, error: authError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${basePath}/auth/callback`,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (authError) {
        setActionError(authError.message);
        return;
      }
      if (data?.url) {
        navigating = true;
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Không thể khởi tạo đăng nhập Google. Vui lòng thử lại.'
      );
    } finally {
      if (!navigating) {
        setLoading(false);
      }
    }
  };

  return (
    <main className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="max-w-sm w-full bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 flex items-center gap-3">
          <div className="p-2.5 bg-[#31C3E3] rounded-lg text-slate-950 shrink-0">
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900 leading-snug">
              Quản Lý Kho & Chi Nhánh
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Hệ thống Vận hành Kho Gạch & Thiết bị Vệ sinh
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <div className="break-words">{errorMessage}</div>
                {errorDetail && (
                  <div className="text-[11px] font-mono text-red-600/90 break-words">
                    Chi tiết: {errorDetail}
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleOAuth}
            disabled={loading}
            className="w-full min-h-[44px] flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span>{loading ? 'Đang chuyển hướng...' : 'Đăng nhập bằng Google'}</span>
          </button>

          <p className="text-xs text-center text-slate-500 leading-relaxed">
            Đăng nhập bằng tài khoản Google công ty để truy cập đúng phân quyền của bạn.
          </p>
        </div>
      </div>
    </main>
  );
}
