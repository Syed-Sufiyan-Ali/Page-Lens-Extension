import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyAuditToSite,
  computeNextCheckAt,
  createNewMonitoredSite,
  isSiteDue,
  loadMonitoredSites,
  loadMonitorSettings,
  loadScoreDropAlerts,
  type MonitoredSite,
  type MonitorFrequency,
  type NativeMonitorSettings,
  runLiveMonitorAudit,
  saveMonitoredSites,
  saveMonitorSettings,
  saveScoreDropAlerts,
  type ScoreDropAlert,
  triggerDesktopDropNotification,
} from '../lib/nativeMonitor';
import { exportAuditAsPdf } from '../lib/pdfReport';
import { normalizeAuditHistoryKey, normalizeUrlInput } from '../lib/urlUtils';
import type { AuditRecord, PillarId } from '../types/audit';
import { MagneticButton } from './LensMotion';

interface SubscribeViewProps {
  initialUrl?: string;
  onNotify?: (msg: string) => void;
  onGoToGrader?: () => void;
  onOpenAuditInGrader?: (audit: AuditRecord) => void;
  onHistoryUpdated?: (audit: AuditRecord) => void;
  onAlertsCountChange?: (unreadCount: number) => void;
}

const PILLAR_SHORT: Array<{ id: PillarId; label: string }> = [
  { id: 'uiux', label: 'UX/UI' },
  { id: 'practicality', label: 'Pract.' },
  { id: 'aesthetics', label: 'Aesth.' },
  { id: 'performance', label: 'Perf.' },
  { id: 'accessibility', label: 'A11y' },
];

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return 'Unknown';
  const diffMs = target - Date.now();
  const absMin = Math.round(Math.abs(diffMs) / 60_000);
  if (absMin < 1) return diffMs <= 0 ? 'Just now' : 'Due now';
  if (absMin < 60) return diffMs <= 0 ? `${absMin}m ago` : `In ${absMin}m`;
  const absHours = Math.round(absMin / 60);
  if (absHours < 48) return diffMs <= 0 ? `${absHours}h ago` : `In ${absHours}h`;
  const absDays = Math.round(absHours / 24);
  return diffMs <= 0 ? `${absDays}d ago` : `In ${absDays}d`;
}

function ScoreSparkline({ scores }: { scores: Array<number | null> }) {
  const valid = scores.filter((s): s is number => typeof s === 'number');
  if (valid.length < 2) return null;
  const ordered = [...valid].reverse(); // oldest -> newest
  const min = Math.max(0, Math.min(...ordered) - 6);
  const max = Math.min(100, Math.max(...ordered) + 6);
  const span = Math.max(10, max - min);
  const width = 120;
  const height = 28;
  const points = ordered
    .map((val, idx) => {
      const x = (idx / (ordered.length - 1)) * (width - 8) + 4;
      const y = height - 4 - ((val - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const latest = ordered[ordered.length - 1];
  const prev = ordered[ordered.length - 2];
  const stroke = latest < prev ? '#BE123C' : '#521B29';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0"
      aria-label="Recent score trajectory"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function SubscribeView({
  initialUrl = '',
  onNotify,
  onGoToGrader,
  onOpenAuditInGrader,
  onHistoryUpdated,
  onAlertsCountChange,
}: SubscribeViewProps) {
  const [sites, setSites] = useState<MonitoredSite[]>(() => loadMonitoredSites());
  const [alerts, setAlerts] = useState<ScoreDropAlert[]>(() => loadScoreDropAlerts());
  const [settings, setSettings] = useState<NativeMonitorSettings>(() => loadMonitorSettings());

  const [urlInput, setUrlInput] = useState(initialUrl);
  const [frequency, setFrequency] = useState<MonitorFrequency>('daily');
  const [allowSpaRender, setAllowSpaRender] = useState(true);

  const [isAdding, setIsAdding] = useState(false);
  const [checkingSiteId, setCheckingSiteId] = useState<string | null>(null);
  const [isRunningDue, setIsRunningDue] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission),
  );

  const autoRanRef = useRef(false);

  const syncAlertsCount = useCallback(
    (nextAlerts: ScoreDropAlert[]) => {
      const unread = nextAlerts.filter((a) => !a.acknowledged).length;
      onAlertsCountChange?.(unread);
    },
    [onAlertsCountChange],
  );

  useEffect(() => {
    syncAlertsCount(alerts);
  }, [alerts, syncAlertsCount]);

  const dueSites = useMemo(() => sites.filter((s) => isSiteDue(s)), [sites]);
  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.acknowledged), [alerts]);

  const updateSites = useCallback((updater: (prev: MonitoredSite[]) => MonitoredSite[]) => {
    setSites((prev) => {
      const next = updater(prev);
      saveMonitoredSites(next);
      return next;
    });
  }, []);

  const updateAlerts = useCallback((updater: (prev: ScoreDropAlert[]) => ScoreDropAlert[]) => {
    setAlerts((prev) => {
      const next = updater(prev);
      saveScoreDropAlerts(next);
      return next;
    });
  }, []);

  const checkSingleSite = useCallback(
    async (site: MonitoredSite, silent = false) => {
      setCheckingSiteId(site.id);
      try {
        const audit = await runLiveMonitorAudit(site.url, {
          allowHeadlessSpaFallback: allowSpaRender,
        });
        const { updatedSite, newAlert } = applyAuditToSite({ site, audit });
        updateSites((prev) => prev.map((item) => (item.id === site.id ? updatedSite : item)));
        onHistoryUpdated?.(audit);

        if (newAlert) {
          updateAlerts((prev) => [newAlert, ...prev]);
          if (settings.browserNotifications) {
            triggerDesktopDropNotification(newAlert);
          }
          onNotify?.(
            `Score drop alert: ${updatedSite.title} fell ${newAlert.drop} pts (${newAlert.previousScore} -> ${newAlert.currentScore})`,
          );
        } else if (!silent) {
          onNotify?.(
            audit.overallScore === null
              ? `Checked ${updatedSite.title} — N/A`
              : `Checked ${updatedSite.title} — ${audit.overallScore}/100 (${audit.overallGrade})`,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Check failed.';
        updateSites((prev) =>
          prev.map((item) =>
            item.id === site.id
              ? {
                  ...item,
                  lastCheckedAt: new Date().toISOString(),
                  lastError: msg,
                }
              : item,
          ),
        );
        if (!silent) {
          onNotify?.(`Monitor check failed for ${site.title}: ${msg}`);
        }
      } finally {
        setCheckingSiteId((curr) => (curr === site.id ? null : curr));
      }
    },
    [allowSpaRender, onHistoryUpdated, onNotify, settings.browserNotifications, updateAlerts, updateSites],
  );

  const runAllDueChecks = useCallback(
    async (silent = false) => {
      const currentSites = loadMonitoredSites();
      const due = currentSites.filter((s) => isSiteDue(s));
      if (due.length === 0) return;

      setIsRunningDue(true);
      try {
        for (const site of due) {
          await checkSingleSite(site, silent);
        }
        if (!silent) {
          onNotify?.(`Finished checking ${due.length} due site(s)`);
        }
      } finally {
        setIsRunningDue(false);
      }
    },
    [checkSingleSite, onNotify],
  );

  useEffect(() => {
    if (autoRanRef.current) return;
    if (!settings.autoCheckOnOpen) return;
    const due = sites.filter((s) => isSiteDue(s));
    if (due.length === 0) return;
    autoRanRef.current = true;
    void runAllDueChecks(true);
  }, [runAllDueChecks, settings.autoCheckOnOpen, sites]);

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeUrlInput(urlInput, { stripHash: true, allowLocalhost: false });
    if (!normalized) {
      setFormError('Enter a valid public website URL (for example, https://example.com).');
      return;
    }

    const key = normalizeAuditHistoryKey(normalized) || normalized.toLowerCase();
    const existing = sites.find((s) => s.normalizedKey === key);
    if (existing) {
      setFormError('This website is already in your watchlist. Use Check Now on its card below.');
      return;
    }

    setFormError(null);
    setIsAdding(true);
    setUrlInput(normalized);

    try {
      const audit = await runLiveMonitorAudit(normalized, {
        allowHeadlessSpaFallback: allowSpaRender,
      });
      const newSite = createNewMonitoredSite({
        rawUrl: normalized,
        frequency,
        audit,
      });
      updateSites((prev) => [newSite, ...prev]);
      onHistoryUpdated?.(audit);
      setUrlInput('');
      onNotify?.(
        audit.overallScore === null
          ? `Added ${newSite.title} to watchlist`
          : `Monitoring ${newSite.title} — baseline ${audit.overallScore}/100`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to run baseline check.');
    } finally {
      setIsAdding(false);
    }
  };

  const toggleAutoCheck = () => {
    setSettings((prev) => {
      const next = { ...prev, autoCheckOnOpen: !prev.autoCheckOnOpen };
      saveMonitorSettings(next);
      return next;
    });
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof Notification === 'undefined') {
      onNotify?.('Browser desktop notifications are not supported in this browser.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      const enabled = perm === 'granted';
      setSettings((prev) => {
        const next = { ...prev, browserNotifications: enabled };
        saveMonitorSettings(next);
        return next;
      });
      onNotify?.(
        enabled
          ? 'Browser score-drop notifications enabled.'
          : 'Browser notification permission was not granted.',
      );
    } catch {
      onNotify?.('Unable to request notification permission.');
    }
  };

  const toggleFrequency = (site: MonitoredSite) => {
    const nextFreq: MonitorFrequency = site.frequency === 'daily' ? 'weekly' : 'daily';
    const baseTime = site.lastCheckedAt ? new Date(site.lastCheckedAt) : new Date();
    updateSites((prev) =>
      prev.map((item) =>
        item.id === site.id
          ? {
              ...item,
              frequency: nextFreq,
              nextCheckAt: computeNextCheckAt(baseTime, nextFreq),
            }
          : item,
      ),
    );
    onNotify?.(`Updated ${site.title} cadence to ${nextFreq}`);
  };

  const togglePause = (site: MonitoredSite) => {
    updateSites((prev) =>
      prev.map((item) => (item.id === site.id ? { ...item, paused: !item.paused } : item)),
    );
  };

  const removeSite = (site: MonitoredSite) => {
    updateSites((prev) => prev.filter((item) => item.id !== site.id));
    updateAlerts((prev) => prev.filter((a) => a.siteId !== site.id));
    onNotify?.(`Removed ${site.title} from watchlist`);
  };

  const acknowledgeAlert = (alertId: string) => {
    updateAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)),
    );
  };

  const clearAcknowledgedAlerts = () => {
    updateAlerts((prev) => prev.filter((a) => !a.acknowledged));
  };

  const handleDownloadPdf = (site: MonitoredSite) => {
    if (!site.latestAudit) {
      onNotify?.('Run a check first to generate a PDF report.');
      return;
    }
    const filename = exportAuditAsPdf(site.latestAudit);
    onNotify?.(`Downloaded ${filename}`);
  };

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-8 px-4 py-6 sm:px-8 sm:py-9">
      {/* Header Plate */}
      <section className="relative overflow-hidden rounded-2xl surface-plate p-6 sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 workbench-grid opacity-30" />
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="font-mono text-xs text-[#762B3C]">
              Native In-App Watchlist · Baseline Tracking &amp; Score-Drop Alerts
            </div>
            <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-[#241016] sm:text-3xl">
              Website Health Monitor
            </h1>
            <p className="text-sm leading-relaxed text-[#5A3F47]">
              Watch any public website directly inside PageLens. Your first scan sets the baseline score; future daily or weekly checks flag 10+ point drops under the same scoring version and generate full PDF reports on demand.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={toggleAutoCheck}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                settings.autoCheckOnOpen
                  ? 'border-[#521B29] bg-[#521B29] text-[#FFF9F0]'
                  : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Auto-check due on open: {settings.autoCheckOnOpen ? 'On' : 'Off'}</span>
            </button>

            {notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={handleEnableBrowserAlerts}
                className="inline-flex items-center gap-2 rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2 text-xs font-semibold text-[#4A2530] hover:border-[#521B29] cursor-pointer"
              >
                {settings.browserNotifications && notifPermission === 'granted' ? (
                  <Bell className="h-3.5 w-3.5 text-[#521B29]" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )}
                <span>
                  {settings.browserNotifications && notifPermission === 'granted'
                    ? 'Desktop Alerts On'
                    : 'Enable Desktop Alerts'}
                </span>
              </button>
            )}

            {dueSites.length > 0 && (
              <button
                type="button"
                disabled={isRunningDue}
                onClick={() => void runAllDueChecks(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-4 py-2 text-xs font-semibold text-[#FFF9F0] shadow-[0_8px_18px_-8px_rgba(82,27,41,0.45)] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRunningDue ? 'animate-spin' : ''}`} />
                <span>
                  {isRunningDue ? 'Checking due sites...' : `Run Due Checks (${dueSites.length})`}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Score Drop Alerts Feed */}
      {alerts.length > 0 && (
        <section className="rounded-2xl surface-plate p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#BE123C]/12 text-[#BE123C]">
                <TrendingDown className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-[#241016]">
                  Score-Drop Warnings ({unreadAlerts.length} unread)
                </h2>
                <p className="text-xs text-[#5A3F47]">
                  Triggered when overall score drops 10+ points under the same scoring version.
                </p>
              </div>
            </div>
            {alerts.some((a) => a.acknowledged) && (
              <button
                type="button"
                onClick={clearAcknowledgedAlerts}
                className="text-xs font-semibold text-[#521B29] hover:underline cursor-pointer"
              >
                Clear dismissed alerts
              </button>
            )}
          </div>

          <div className="space-y-3">
            {alerts.map((alert) => {
              const site = sites.find((s) => s.id === alert.siteId);
              return (
                <div
                  key={alert.id}
                  className={`rounded-xl border p-4 transition-opacity ${
                    alert.acknowledged
                      ? 'border-[#DDD0C2] bg-[#FAF4EA] opacity-75'
                      : 'border-[#BE123C]/30 bg-[#FFF1F2]'
                  }`}
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[#BE123C] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                          -{alert.drop} PTS
                        </span>
                        <span className="font-display text-sm font-semibold text-[#241016]">
                          {alert.title}
                        </span>
                        <span className="font-mono text-xs text-[#762B3C]">
                          {alert.previousScore} &rarr; {alert.currentScore}
                        </span>
                        <span className="font-mono text-[11px] text-[#8E7078]">
                          v{alert.scoringVersion} &middot; {formatRelativeTime(alert.createdAt)}
                        </span>
                      </div>
                      <div className="font-mono text-xs text-[#5A3F47]">{alert.url}</div>
                      <div className="flex flex-wrap gap-2 pt-1.5">
                        {alert.pillarDeltas.map((pd) => {
                          if (pd.delta === null || pd.delta === 0) return null;
                          const neg = pd.delta < 0;
                          return (
                            <span
                              key={pd.id}
                              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                                neg
                                  ? 'border-[#BE123C]/25 bg-white text-[#BE123C]'
                                  : 'border-[#15803D]/25 bg-white text-[#15803D]'
                              }`}
                            >
                              {pd.name}: {pd.delta > 0 ? `+${pd.delta}` : pd.delta}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {site?.latestAudit && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(site)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-semibold text-[#241016] hover:border-[#521B29] cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </button>
                          {onOpenAuditInGrader && (
                            <button
                              type="button"
                              onClick={() => onOpenAuditInGrader(site.latestAudit!)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-1.5 text-xs font-semibold text-[#521B29] hover:border-[#521B29] cursor-pointer"
                            >
                              <span>Inspect</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {!alert.acknowledged && (
                        <button
                          type="button"
                          onClick={() => acknowledgeAlert(alert.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#521B29] px-3 py-1.5 text-xs font-semibold text-[#FFF9F0] cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Dismiss</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Add Site Form */}
      <section className="rounded-2xl surface-plate p-6 sm:p-7">
        <form onSubmit={handleAddSite} className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1fr_auto_auto] lg:items-end">
            <div className="space-y-1.5">
              <label htmlFor="native-monitor-url" className="block text-xs font-semibold text-[#241016]">
                Add Public Website to Watchlist
              </label>
              <input
                id="native-monitor-url"
                type="text"
                inputMode="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] px-4 py-3 text-sm text-[#241016] placeholder-[#8E7078] focus:border-[#521B29] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#241016]">Cadence</div>
              <div className="flex gap-2">
                {(['daily', 'weekly'] as const).map((cadence) => {
                  const active = frequency === cadence;
                  return (
                    <button
                      key={cadence}
                      type="button"
                      onClick={() => setFrequency(cadence)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-3 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                        active
                          ? 'border-[#521B29] bg-[#521B29] text-[#FFF9F0]'
                          : 'border-[#DDD0C2] bg-[#FFF9F0] text-[#4A2530] hover:border-[#521B29]/50'
                      }`}
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{cadence}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <MagneticButton
              type="submit"
              disabled={isAdding}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#521B29] to-[#762B3C] px-6 py-3 text-sm font-semibold text-[#FFF9F0] shadow-[0_12px_26px_-10px_rgba(82,27,41,0.55)] transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{isAdding ? 'Running baseline scan...' : 'Start Monitoring'}</span>
            </MagneticButton>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#5A3F47] cursor-pointer">
            <input
              type="checkbox"
              checked={allowSpaRender}
              onChange={(e) => setAllowSpaRender(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#C6B2A6] accent-[#521B29]"
            />
            <span>Automatically render JavaScript SPA pages with headless browser when needed</span>
          </label>

          {formError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#8E1C2E]/25 bg-[#FDEEEF] px-4 py-3 text-xs text-[#7E1626]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </form>
      </section>

      {/* Watchlist Grid */}
      {sites.length === 0 ? (
        <section className="rounded-2xl surface-plate p-10 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#521B29]/10 text-[#521B29]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#241016]">
              No sites in your watchlist yet
            </h2>
            <p className="mx-auto max-w-md text-sm text-[#5A3F47]">
              Add any public URL above to run an initial baseline audit, track score changes over time, and get instant warnings if a score drops 10+ points.
            </p>
          </div>
          {onGoToGrader && (
            <button
              type="button"
              onClick={onGoToGrader}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#521B29] hover:underline cursor-pointer"
            >
              <span>Or run a one-off audit in the Live Grader</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </section>
      ) : (
        <section className="grid gap-5 md:grid-cols-2">
          {sites.map((site) => {
            const isChecking = checkingSiteId === site.id;
            const due = isSiteDue(site);
            const deltaFromBaseline =
              typeof site.lastScore === 'number' &&
              typeof site.baselineScore === 'number' &&
              site.lastScoringVersion === site.baselineScoringVersion
                ? site.lastScore - site.baselineScore
                : null;
            const latestSnap = site.snapshots[0];
            const hasUnreadAlert = unreadAlerts.some((a) => a.siteId === site.id);

            return (
              <article
                key={site.id}
                className={`rounded-2xl surface-plate p-5 sm:p-6 flex flex-col justify-between gap-4 ${
                  hasUnreadAlert ? 'ring-1 ring-[#BE123C]/40' : ''
                }`}
              >
                <div className="space-y-4">
                  {/* Card Top */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate font-display text-base font-semibold text-[#241016]">
                          {site.title}
                        </h3>
                        {site.paused ? (
                          <span className="rounded-md bg-[#EAE1D3] px-2 py-0.5 text-[11px] font-semibold text-[#5A3F47]">
                            Paused
                          </span>
                        ) : hasUnreadAlert ? (
                          <span className="rounded-md bg-[#FDEEEF] px-2 py-0.5 text-[11px] font-semibold text-[#BE123C]">
                            Score Drop Alert
                          </span>
                        ) : due ? (
                          <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
                            Due Now
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#EBF7EE] px-2 py-0.5 text-[11px] font-semibold text-[#1B5E20]">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Active</span>
                          </span>
                        )}
                      </div>

                      <a
                        href={site.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-[#762B3C] hover:underline"
                      >
                        <span className="truncate">{site.url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>

                    {/* Score Display */}
                    <div className="text-right shrink-0">
                      <div className="font-display text-2xl font-bold tabular-nums text-[#241016]">
                        {site.lastScore === null ? 'N/A' : site.lastScore}
                        <span className="ml-1 text-xs font-semibold text-[#762B3C]">
                          {site.lastGrade || ''}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#5A3F47]">
                        Baseline: {site.baselineScore === null ? 'N/A' : site.baselineScore}
                        {deltaFromBaseline !== null && deltaFromBaseline !== 0 && (
                          <span
                            className={`ml-1.5 inline-flex items-center font-semibold ${
                              deltaFromBaseline > 0 ? 'text-[#15803D]' : 'text-[#BE123C]'
                            }`}
                          >
                            {deltaFromBaseline > 0 ? (
                              <TrendingUp className="mr-0.5 h-3 w-3" />
                            ) : (
                              <TrendingDown className="mr-0.5 h-3 w-3" />
                            )}
                            {deltaFromBaseline > 0 ? `+${deltaFromBaseline}` : deltaFromBaseline}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Sparkline & Pillars */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAE1D3] bg-[#FAF4EA]/80 px-3.5 py-2.5">
                    <div className="flex flex-wrap gap-2">
                      {PILLAR_SHORT.map((p) => {
                        const val = latestSnap?.pillars?.[p.id] ?? null;
                        return (
                          <div key={p.id} className="text-center px-1">
                            <div className="text-[10px] font-medium text-[#7A5C64]">{p.label}</div>
                            <div className="font-mono text-xs font-semibold tabular-nums text-[#241016]">
                              {val === null ? 'N/A' : val}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <ScoreSparkline scores={site.snapshots.map((s) => s.overallScore)} />
                  </div>

                  {site.lastError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#8E1C2E]/20 bg-[#FDEEEF] px-3 py-2 text-xs text-[#7E1626]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{site.lastError}</span>
                    </div>
                  )}
                </div>

                {/* Card Footer & Controls */}
                <div className="space-y-3 border-t border-[#EAE1D3] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#5A3F47]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Checked {formatRelativeTime(site.lastCheckedAt)} &middot; Next{' '}
                      {site.paused ? 'paused' : formatRelativeTime(site.nextCheckAt)}
                    </span>
                    <span>
                      {site.snapshots.length} check(s) &middot; Rubric v{site.lastScoringVersion || '—'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={isChecking || isRunningDue}
                        onClick={() => void checkSingleSite(site)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#521B29] px-3 py-1.5 text-xs font-semibold text-[#FFF9F0] hover:opacity-95 disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${isChecking ? 'animate-spin' : ''}`} />
                        <span>{isChecking ? 'Checking...' : 'Check Now'}</span>
                      </button>

                      {site.latestAudit && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(site)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1.5 text-xs font-semibold text-[#241016] hover:border-[#521B29] cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            <span>PDF</span>
                          </button>

                          {onOpenAuditInGrader && (
                            <button
                              type="button"
                              onClick={() => onOpenAuditInGrader(site.latestAudit!)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1.5 text-xs font-semibold text-[#521B29] hover:border-[#521B29] cursor-pointer"
                            >
                              <span>Open</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleFrequency(site)}
                        className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1.5 text-xs font-medium capitalize text-[#4A2530] hover:border-[#521B29] cursor-pointer"
                        title="Switch between daily and weekly schedule"
                      >
                        {site.frequency}
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePause(site)}
                        aria-label={site.paused ? 'Resume monitoring' : 'Pause monitoring'}
                        title={site.paused ? 'Resume monitoring' : 'Pause monitoring'}
                        className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-1.5 text-[#4A2530] hover:border-[#521B29] cursor-pointer"
                      >
                        {site.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSite(site)}
                        aria-label="Remove site from watchlist"
                        title="Remove site from watchlist"
                        className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-1.5 text-[#7E1626] hover:border-[#BE123C] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
