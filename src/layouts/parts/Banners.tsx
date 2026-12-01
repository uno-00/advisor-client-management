import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MailCheck, MessageSquareReply, PauseCircle, WifiOff } from 'lucide-react';
import { useSystemStatus } from '@/hooks/useSystemStatus';

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Global notices under the top bar: offline, automation paused, emails waiting for approval. */
export function Banners() {
  const online = useOnline();
  const { data } = useSystemStatus();

  return (
    <div className="space-y-px">
      {!online && (
        <div role="status" className="flex items-center gap-2 bg-slate-100 px-4 py-2 text-sm text-slate-900 border-b border-line sm:px-6">
          <WifiOff className="h-4 w-4" /> You're offline. Changes can't be saved until the connection returns.
        </div>
      )}
      {data?.automationPaused && (
        <div role="status" className="flex items-center gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-900 sm:px-6">
          <PauseCircle className="h-4 w-4" />
          <span>Automation is paused. No reminders, tasks or drafts are being created.</span>
          <Link to="/settings/automation" className="ml-auto inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
            Resume <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
      {!!data?.unreadReplies && (
        <div role="status" className="flex items-center gap-2 bg-rose-50 px-4 py-2 text-sm text-rose-900 sm:px-6">
          <MessageSquareReply className="h-4 w-4" />
          <span>
            <strong>{data.unreadReplies}</strong> new {data.unreadReplies === 1 ? 'message' : 'messages'} from clients.
          </span>
          <Link to="/messages?status=unread" className="ml-auto inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
            Read <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
      {!!data?.pendingApprovals && (
        <div role="status" className="flex items-center gap-2 bg-navy-50 px-4 py-2 text-sm text-navy-800 sm:px-6">
          <MailCheck className="h-4 w-4" />
          <span>
            <strong>{data.pendingApprovals}</strong> email {data.pendingApprovals === 1 ? 'draft is' : 'drafts are'} waiting for your approval. Nothing is sent until you approve.
          </span>
          <Link to="/email" className="ml-auto inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
            Review <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
