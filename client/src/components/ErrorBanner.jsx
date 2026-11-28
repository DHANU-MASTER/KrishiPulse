import { AlertCircle, RotateCw } from 'lucide-react';

export default function ErrorBanner({ message, onRetry, retryLabel = 'Retry' }) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="kp-alert-card p-3.5 flex items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="w-4 h-4 text-[#D84315] shrink-0 mt-0.5" />
        <p className="text-xs font-medium text-[#7F270B] leading-relaxed break-words">
          {message}
        </p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#F5C5A3] text-xs font-semibold text-[#D84315] hover:bg-[#FFF8F2] flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
          <span>{retryLabel}</span>
        </button>
      )}
    </div>
  );
}
