import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  KeyRound,
  MinusCircle,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { AuditLogRecord, UserDTO, UserRole } from '../../../shared/types.ts';
import { PageHeader, TableSkeleton, useToast } from '../components/UIPrimitives.tsx';
import { apiRequest } from '../services/api.ts';

export function AdminPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [reconnecting, setReconnecting] = useState(false);

  const { data: usersData, isLoading: usersLoading } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiRequest<{ users: UserDTO[] }>('/users'),
  });

  const { data: healthData } = useQuery({
    queryKey: ['system-health'],
    queryFn: () =>
      apiRequest<{
        status: string;
        database: { mode: string; mongodbConfigured: boolean; mongodbStatus: string; mongodbError: string | null };
        providers: Record<string, boolean>;
      }>('/health'),
  });

  const { data: auditData } = useQuery({
    queryKey: ['audit-logs-preview'],
    queryFn: () => apiRequest<{ logs: AuditLogRecord[] }>('/audit'),
  });

  const updateUserRole = async (userId: string, role: UserRole) => {
    try {
      await apiRequest(`/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-logs-preview'] });
      pushToast('success', `Updated role to ${role}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Role update failed');
    }
  };

  const retryMongo = async () => {
    setReconnecting(true);
    try {
      const res = await apiRequest<{ database: any }>('/admin/reconnect-db', {
        method: 'POST',
      });
      await queryClient.invalidateQueries({ queryKey: ['system-health'] });
      pushToast(
        res.database.mongodbStatus === 'CONNECTED' ? 'success' : 'error',
        `MongoDB status: ${res.database.mongodbStatus}`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Reconnect failed');
    } finally {
      setReconnecting(false);
    }
  };

  const users = usersData?.users || [];
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [users, userSearch, roleFilter]);

  if (usersLoading) return <TableSkeleton rows={6} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management & System Administration"
        subtitle="Assign role-based access controls, monitor persistence status, and verify server-side AI provider configuration."
        actions={
          <button
            type="button"
            onClick={() => navigate('/audit')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#246BFD]/35 text-[#246BFD] dark:text-[#19D5E8] hover:bg-[#246BFD]/10 whitespace-nowrap transition-colors"
          >
            <span>Open Full Audit Trail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        }
      />

      {/* System & Database Health */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#246BFD] dark:text-[#19D5E8]" />
              <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
                Database & Persistence Status
              </h2>
            </div>
            <button
              type="button"
              onClick={retryMongo}
              disabled={reconnecting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD] hover:bg-[#EDF1FA] dark:hover:bg-[#15204B] disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3 h-3 text-[#246BFD] dark:text-[#19D5E8] ${reconnecting ? 'animate-spin' : ''}`} />
              <span>Retry MongoDB</span>
            </button>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A] text-xs space-y-1.5 text-[#0B1230] dark:text-[#F1F5FD] font-mono">
            <div>Active Mode: {healthData?.database.mode || 'Unknown'}</div>
            <div>MongoDB Configured: {String(healthData?.database.mongodbConfigured ?? false)}</div>
            <div>MongoDB Status: {healthData?.database.mongodbStatus || 'Unknown'}</div>
            {healthData?.database.mongodbError && (
              <div className="text-[#E5484D] dark:text-[#F87171] break-words">
                Error: {healthData.database.mongodbError}
              </div>
            )}
            {healthData?.database.mongodbStatus === 'CONNECTION_ERROR' && (
              <div className="pt-1 font-sans text-[#C4820A] dark:text-[#FBBF24]">
                Tip: For Cloud Run / AI Studio preview, allow 0.0.0.0/0 in MongoDB Atlas Network Access, then click Retry MongoDB.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#7957FF] dark:text-[#A78BFA]" />
            <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
              Server Provider Secrets Status
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
            {Object.entries(healthData?.providers || {}).map(([p, ok]) => (
              <div
                key={p}
                className="flex items-center justify-between p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A]"
              >
                <span className="capitalize font-sans font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                  {p}
                </span>
                {ok ? (
                  <span className="inline-flex items-center gap-1 text-[#13A878] dark:text-[#34D399]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>CONFIGURED</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#5A6786] dark:text-[#96A7CC]">
                    <MinusCircle className="w-3.5 h-3.5" />
                    <span>NOT SET</span>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* User Management */}
      <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-[#E2E8F4] dark:border-[#1E2A4A] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#246BFD] dark:text-[#19D5E8]" />
            <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
              User & Role Management ({filteredUsers.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#5A6786] dark:text-[#96A7CC] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name or email..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD] w-52 focus:outline-none focus:border-[#246BFD]"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
              aria-label="Filter users by role"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD]"
            >
              <option value="ALL">All Roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="LEGAL_REVIEWER">LEGAL_REVIEWER</option>
              <option value="USER">USER</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#5A6786] dark:text-[#96A7CC]">
              <tr>
                <th className="px-5 py-3 font-medium">Name / Email</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium text-right">Monthly Budget</th>
                <th className="px-5 py-3 font-medium text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F4] dark:divide-[#1E2A4A]">
              {filteredUsers.map((u) => (
                <tr
                  key={u.id}
                  className="hover:bg-[#F5F7FC]/70 dark:hover:bg-[#15204B]/50 transition-colors"
                >
                  <td className="px-5 py-3">
                    <div className="font-semibold text-[#0B1230] dark:text-[#F1F5FD]">{u.name}</div>
                    <div className="text-[#5A6786] dark:text-[#96A7CC]">{u.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      onChange={(e) => updateUserRole(u.id, e.target.value as UserRole)}
                      aria-label={`Role for ${u.email}`}
                      className="px-2.5 py-1 rounded-md border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD] font-mono focus:outline-none focus:border-[#246BFD]"
                    >
                      <option value="USER">USER</option>
                      <option value="LEGAL_REVIEWER">LEGAL_REVIEWER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1230] dark:text-[#F1F5FD]">
                    ${u.monthlyBudgetUsd.toFixed(2)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#5A6786] dark:text-[#96A7CC]">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Audit Summary */}
      <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-[#E2E8F4] dark:border-[#1E2A4A] flex items-center justify-between gap-3">
          <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
            Recent Security & Governance Events
          </h2>
          <button
            type="button"
            onClick={() => navigate('/audit')}
            className="text-xs font-semibold text-[#246BFD] dark:text-[#19D5E8] hover:underline"
          >
            View All ({auditData?.logs.length || 0})
          </button>
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#5A6786] dark:text-[#96A7CC]">
              <tr>
                <th className="px-5 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F4] dark:divide-[#1E2A4A]">
              {(auditData?.logs || []).slice(0, 10).map((log) => (
                <tr key={log.id} className="hover:bg-[#F5F7FC]/70 dark:hover:bg-[#15204B]/40">
                  <td className="px-5 py-2.5 tabular-nums whitespace-nowrap text-[#5A6786] dark:text-[#96A7CC]">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#246BFD] dark:text-[#19D5E8]">
                    {log.action}
                  </td>
                  <td className="px-4 py-2.5 text-[#0B1230] dark:text-[#F1F5FD]">
                    {log.actorEmail || 'SYSTEM'} ({log.actorRole})
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold">
                    <span
                      className={
                        log.status === 'SUCCESS'
                          ? 'text-[#13A878] dark:text-[#34D399]'
                          : log.status === 'DENIED'
                            ? 'text-[#C4820A] dark:text-[#FBBF24]'
                            : 'text-[#E5484D] dark:text-[#F87171]'
                      }
                    >
                      {log.status}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-[#5A6786] dark:text-[#96A7CC] max-w-sm truncate">
                    {log.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
