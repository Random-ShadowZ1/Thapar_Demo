import React from 'react';
import { CloudDownload } from 'lucide-react';

interface RelayNovaLogoProps {
  collapsed?: boolean;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const RelayNovaLogo: React.FC<RelayNovaLogoProps> = ({ collapsed = false, className = '', size = 'md' }) => (
  <div className={`flex min-w-0 items-center gap-3 select-none ${className}`} aria-label="RelayNova">
    <span className={`${size === 'lg' ? 'h-11 w-11' : 'h-9 w-9'} shrink-0 rounded-xl bg-emerald-400/10 border border-emerald-400/25 flex items-center justify-center`}>
      <CloudDownload className="h-5 w-5 text-emerald-300" strokeWidth={1.8} aria-hidden="true" />
    </span>
    {!collapsed && <span className="min-w-0 whitespace-nowrap">
      <span className="block text-lg font-semibold tracking-tight text-white">Relay<span className="text-emerald-300">Nova</span></span>
      <span className="block text-[10px] tracking-wide text-slate-400">Care beyond connectivity</span>
    </span>}
  </div>
);
