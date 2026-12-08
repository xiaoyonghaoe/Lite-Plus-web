import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import AdminMultiSelect from "@/components/admin/AdminMultiSelect";
import {
  AdminListFiltersBar,
  AdminListSearch,
  AdminListSelect,
  AdminListShell,
} from "@/components/admin/AdminListShell";
import {
  Calendar,
  CheckCircle2,
  CircleDollarSign,
  FilterOff,
  Server,
  WalletCards,
  X,
} from "@/components/admin/muiIcons";
import { Badge } from "@/components/admin/ui";
import Flag from "@/components/Flag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DEFAULT_EXPIRY_TIMEZONE,
  formatInstantInTimezone,
  normalizeExpiryTimezone,
} from "@/lib/expiryDateTime";
import {
  billingCurrencySymbol,
  billingDate,
  formatBillingMicros,
  formatBillingMoney,
  parseBillingMicros,
  readExcludedRenewalClients,
  writeExcludedRenewalClients,
  type BillingCurrency,
  type BillingRenewalPlan,
  type BillingRenewalPlanItem,
} from "@/utils/billing";
import { localizeBillingError } from "@/utils/billingI18n";
import { getRegionCode, getRegionDisplayName } from "@/utils/regionHelper";

const panelSx = {
  overflow: "hidden",
  borderRadius: "8px",
  borderColor: "divider",
  bgcolor: "background.paper",
  boxShadow: "none",
};

const metricGridSx = {
  display: "grid",
  gridTemplateColumns: {
    xs: "repeat(2, minmax(0, 1fr))",
    md: "repeat(4, minmax(0, 1fr))",
  },
  gap: { xs: 1.25, md: 1.75 },
};

function RenewalMetricCard({
  label,
  value,
  helper,
  icon,
  tone = "blue",
  loading,
}: {
  label: string;
  value: string;
  helper: string;
  icon: ReactNode;
  tone?: "blue" | "green" | "orange";
  loading?: boolean;
}) {
  const colors = {
    blue: { bg: "rgba(14, 134, 221, 0.12)", fg: "#0E86DD" },
    green: { bg: "rgba(17, 141, 87, 0.12)", fg: "#118D57" },
    orange: { bg: "rgba(255, 171, 0, 0.15)", fg: "#B76E00" },
  }[tone];
  return (
    <Paper variant="outlined" sx={{ ...panelSx, minWidth: 0, minHeight: 124, p: { xs: 1.5, sm: 2 } }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Typography color="text.secondary" sx={{ minWidth: 0, fontSize: 13.5, fontWeight: 400 }}>
          {label}
        </Typography>
        <Box sx={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: colors.bg, color: colors.fg, flexShrink: 0 }}>
          {icon}
        </Box>
      </Stack>
      {loading ? <Skeleton width="72%" height={36} /> : (
        <Typography sx={{ mt: 1, overflow: "hidden", textOverflow: "ellipsis", fontSize: { xs: 19, sm: 23 }, lineHeight: 1.3, fontWeight: 400, whiteSpace: "nowrap" }} title={value}>
          {value}
        </Typography>
      )}
      <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: 12, lineHeight: 1.35 }}>
        {helper}
      </Typography>
    </Paper>
  );
}

function billingCycleLabel(t: TFunction, days: number) {
  if (days === -1) return t("billing.cycles.oneTime");
  if (days >= 27 && days <= 32) return t("billing.cycles.monthly");
  if (days >= 87 && days <= 95) return t("billing.cycles.quarterly");
  if (days >= 175 && days <= 185) return t("billing.cycles.semiannual");
  if (days >= 360 && days <= 370) return t("billing.cycles.annual");
  return t("billing.cycles.days", { count: days });
}

function addCalendarMonths(baseYYYYMM: string, offset: number): string {
  const [year, month] = baseYYYYMM.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function currentBeijingYearMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: "Asia/Shanghai",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}`;
}

export function defaultRenewalMonth(): string {
  return addCalendarMonths(currentBeijingYearMonth(), 1);
}

function formatDueInstant(iso: string, tz?: string): { date: string; time: string; zone: string } {
  const zone = normalizeExpiryTimezone(tz || DEFAULT_EXPIRY_TIMEZONE);
  const parts = formatInstantInTimezone(iso, zone);
  if (!parts) return { date: billingDate(iso), time: "", zone };
  return { date: parts.date, time: parts.time, zone };
}

export function BillingRenewalPlanTab({
  data,
  loading,
  error,
  retry,
  currency,
  month,
  onMonthChange,
}: {
  data: BillingRenewalPlan | null;
  loading: boolean;
  error: string;
  retry: () => void;
  currency: BillingCurrency;
  month: string;
  onMonthChange: (nextMonth: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const regionLang = i18n.language.startsWith("zh") ? "zh" : "en";

  const thisMonth = useMemo(() => currentBeijingYearMonth(), []);
  const nextMonth = useMemo(() => addCalendarMonths(thisMonth, 1), [thisMonth]);
  const monthAfterNext = useMemo(() => addCalendarMonths(thisMonth, 2), [thisMonth]);
  const monthOptions = useMemo(() => {
    const list: string[] = [];
    for (let offset = 0; offset <= 12; offset += 1) {
      list.push(addCalendarMonths(thisMonth, offset));
    }
    if (!list.includes(month)) {
      list.unshift(month);
    }
    return list;
  }, [thisMonth, month]);

  const [excluded, setExcluded] = useState<Set<string>>(() => readExcludedRenewalClients(month));
  const [search, setSearch] = useState("");
  const [regions, setRegions] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);

  useEffect(() => {
    setExcluded(readExcludedRenewalClients(month));
  }, [month]);

  const updateExcluded = (updater: (prev: Set<string>) => Set<string>) => {
    setExcluded((prev) => {
      const next = updater(new Set(prev));
      writeExcludedRenewalClients(month, next);
      return next;
    });
  };

  const items = useMemo(() => data?.items ?? [], [data]);

  const regionOptions = useMemo(() => {
    const map = new Map<string, { key: string; region: string }>();
    for (const item of items) {
      const key = getRegionCode(item.region) || "UN";
      if (!map.has(key)) map.set(key, { key, region: item.region || "" });
    }
    return [...map.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((option) => {
        const name = getRegionDisplayName(option.region, regionLang);
        return {
          value: option.key,
          label: name && name !== option.region ? `${name} (${option.key})` : option.key,
          icon: <Flag flag={option.region} compact />,
        };
      });
  }, [items, regionLang]);

  const groupOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string }>();
    for (const item of items) {
      const name = item.group?.trim() || "";
      const key = name || "__none__";
      if (!map.has(key)) {
        map.set(key, { key, label: name || t("admin.nodeTable.ungrouped", "未分组") });
      }
    }
    return [...map.values()]
      .sort((a, b) => {
        if (a.key === "__none__") return 1;
        if (b.key === "__none__") return -1;
        return a.label.localeCompare(b.label);
      })
      .map((option) => ({ value: option.key, label: option.label }));
  }, [items, t]);

  const filteredItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => {
      if (regions.length > 0 && !regions.includes(getRegionCode(item.region) || "UN")) {
        return false;
      }
      if (groups.length > 0) {
        const g = item.group?.trim() || "__none__";
        if (!groups.includes(g)) return false;
      }
      if (needle) {
        const hay = `${item.name} ${item.group} ${item.region} ${getRegionCode(item.region)} ${item.client}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [items, regions, groups, search]);

  // Compute totals across ALL servers due in the target month (always exact integer micros).
  const stats = useMemo(() => {
    let allMicros = 0;
    let payableMicros = 0;
    let selectedServers = 0;
    let selectedRenewals = 0;
    let skippedServers = 0;
    let selectedPendingFX = 0;
    const nativeMicrosByCurrency = new Map<string, number>();

    for (const item of items) {
      const rowMicros = parseBillingMicros(item.total_converted_amount);
      allMicros += rowMicros;
      const isSelected = !excluded.has(item.client);
      if (isSelected) {
        selectedServers += 1;
        selectedRenewals += item.renewal_count;
        payableMicros += rowMicros;
        if (item.pending_fx) selectedPendingFX += 1;
        const unitNative = parseBillingMicros(item.original_amount);
        const cur = (item.original_currency || "").trim().toUpperCase() || currency;
        nativeMicrosByCurrency.set(cur, (nativeMicrosByCurrency.get(cur) || 0) + unitNative * item.renewal_count);
      } else {
        skippedServers += 1;
      }
    }

    const savedMicros = Math.max(0, allMicros - payableMicros);
    const nativeParts = [...nativeMicrosByCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cur, micros]) => formatBillingMoney(formatBillingMicros(micros), cur));

    return {
      allAmount: formatBillingMicros(allMicros),
      payableAmount: formatBillingMicros(payableMicros),
      savedAmount: formatBillingMicros(savedMicros),
      selectedServers,
      selectedRenewals,
      skippedServers,
      selectedPendingFX,
      nativeSummary: nativeParts.length > 0 ? nativeParts.join(" + ") : "--",
      nativeCount: nativeParts.length,
    };
  }, [items, excluded, currency]);

  const toggleItem = (clientId: string) => {
    updateExcluded((next) => {
      if (next.has(clientId)) next.delete(clientId);
      else next.add(clientId);
      return next;
    });
  };

  const visibleSelectedCount = filteredItems.filter((item) => !excluded.has(item.client)).length;
  const allVisibleSelected = filteredItems.length > 0 && visibleSelectedCount === filteredItems.length;
  const someVisibleSelected = visibleSelectedCount > 0 && visibleSelectedCount < filteredItems.length;

  const toggleAllVisible = () => {
    updateExcluded((next) => {
      if (allVisibleSelected) {
        filteredItems.forEach((item) => next.add(item.client));
      } else {
        filteredItems.forEach((item) => next.delete(item.client));
      }
      return next;
    });
  };

  const selectAllInMonth = () => {
    updateExcluded(() => new Set());
  };

  const deselectAllInMonth = () => {
    updateExcluded(() => new Set(items.map((item) => item.client)));
  };

  const activeFilterChips = [
    ...regions.map((value) => ({
      key: `region-${value}`,
      label: t("billing.chips.region", { value: regionOptions.find((item) => item.value === value)?.label || value }),
      remove: () => setRegions((prev) => prev.filter((item) => item !== value)),
    })),
    ...groups.map((value) => ({
      key: `group-${value}`,
      label: t("billing.chips.group", { value: groupOptions.find((item) => item.value === value)?.label || value }),
      remove: () => setGroups((prev) => prev.filter((item) => item !== value)),
    })),
    ...(search.trim() ? [{
      key: "search",
      label: t("billing.chips.search", { value: search.trim() }),
      remove: () => setSearch(""),
    }] : []),
  ];

  const renderDueCell = (item: BillingRenewalPlanItem) => {
    const primary = formatDueInstant(item.due_at, item.expiry_timezone);
    const extraDates = (item.due_dates || []).slice(1).map((iso) => formatDueInstant(iso, item.expiry_timezone).date);
    return (
      <Box>
        <Typography component="div" sx={{ fontSize: 13, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {primary.date}{primary.time ? ` ${primary.time}` : ""}
        </Typography>
        {extraDates.length > 0 ? (
          <Typography component="div" color="text.secondary" sx={{ fontSize: 11.5, fontVariantNumeric: "tabular-nums" }}>
            +{extraDates.join(", ")}
          </Typography>
        ) : null}
        <Stack direction="row" spacing={0.5} useFlexGap sx={{ mt: 0.4, flexWrap: "wrap" }}>
          {item.overdue ? <Badge color="red">{t("billing.status.expired")}</Badge> : null}
          {item.projected ? <Badge color="orange">{t("billing.renewal.projected")}</Badge> : null}
          {item.auto_renewal ? <Badge color="blue">{t("billing.renewal.autoRenew")}</Badge> : null}
        </Stack>
      </Box>
    );
  };

  return (
    <Stack spacing={1.75} data-testid="billing-renewal-plan-tab">
      {error ? (
        <Alert severity="error" action={<Button color="inherit" size="small" onClick={retry}>{t("billing.actions.retry")}</Button>}>
          {localizeBillingError(error, t)}
        </Alert>
      ) : null}
      {stats.selectedPendingFX > 0 ? (
        <Alert severity="warning">
          {t("billing.renewal.pendingFxWarning", { count: stats.selectedPendingFX })}
        </Alert>
      ) : null}

      <Box sx={metricGridSx}>
        <RenewalMetricCard
          label={t("billing.renewal.metrics.payable")}
          value={formatBillingMoney(stats.payableAmount, currency)}
          helper={t("billing.renewal.helpers.payable", {
            selected: stats.selectedServers,
            total: items.length,
            renewals: stats.selectedRenewals,
          })}
          icon={<CircleDollarSign size={18} />}
          tone="blue"
          loading={loading && !data}
        />
        <RenewalMetricCard
          label={t("billing.renewal.metrics.fullTotal")}
          value={formatBillingMoney(stats.allAmount, currency)}
          helper={t("billing.renewal.helpers.fullTotal", {
            month: data?.month || month,
            count: items.length,
            renewals: data?.renewal_count || 0,
          })}
          icon={<Calendar size={18} />}
          tone="orange"
          loading={loading && !data}
        />
        <RenewalMetricCard
          label={t("billing.renewal.metrics.saved")}
          value={formatBillingMoney(stats.savedAmount, currency)}
          helper={t("billing.renewal.helpers.saved", { count: stats.skippedServers })}
          icon={<CheckCircle2 size={18} />}
          tone="green"
          loading={loading && !data}
        />
        <RenewalMetricCard
          label={t("billing.renewal.metrics.nativeBreakdown")}
          value={stats.nativeSummary}
          helper={stats.nativeCount > 0
            ? t("billing.renewal.helpers.nativeCurrencies", { count: stats.nativeCount })
            : t("billing.renewal.helpers.noneSelected")}
          icon={<WalletCards size={18} />}
          tone="blue"
          loading={loading && !data}
        />
      </Box>

      <AdminListShell>
        <AdminListFiltersBar>
          <Stack direction="row" spacing={1.25} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <Stack direction="row" spacing={1.25} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", flex: 1, minWidth: 0 }}>
              <AdminListSelect label={t("billing.renewal.targetMonth")} value={month} onChange={onMonthChange}>
                {monthOptions.map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                    {item === thisMonth ? ` (${t("billing.renewal.thisMonth")})` : ""}
                    {item === nextMonth ? ` (${t("billing.renewal.nextMonth")})` : ""}
                  </MenuItem>
                ))}
              </AdminListSelect>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                {[
                  { value: thisMonth, label: t("billing.renewal.thisMonth") },
                  { value: nextMonth, label: t("billing.renewal.nextMonth") },
                  { value: monthAfterNext, label: t("billing.renewal.monthAfterNext") },
                ].map((preset) => (
                  <Chip
                    key={preset.value}
                    size="small"
                    clickable
                    color={month === preset.value ? "primary" : "default"}
                    variant={month === preset.value ? "filled" : "outlined"}
                    label={preset.label}
                    onClick={() => onMonthChange(preset.value)}
                  />
                ))}
              </Stack>
              <AdminMultiSelect
                label={t("billing.filters.region")}
                ariaLabel={t("billing.filters.region")}
                value={regions}
                onChange={setRegions}
                options={regionOptions}
              />
              <AdminMultiSelect
                label={t("billing.filters.group")}
                ariaLabel={t("billing.filters.group")}
                value={groups}
                onChange={setGroups}
                options={groupOptions}
              />
              <AdminListSearch
                value={search}
                onChange={setSearch}
                placeholder={t("billing.filters.searchPlaceholder")}
              />
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0, alignItems: "center" }}>
              <Button
                size="small"
                variant="outlined"
                disabled={items.length === 0 || stats.skippedServers === 0}
                onClick={selectAllInMonth}
              >
                {t("billing.renewal.selectAll")}
              </Button>
              <Button
                size="small"
                color="inherit"
                variant="outlined"
                disabled={items.length === 0 || stats.selectedServers === 0}
                onClick={deselectAllInMonth}
              >
                {t("billing.renewal.deselectAll")}
              </Button>
            </Stack>
          </Stack>

          <Collapse in={activeFilterChips.length > 0} timeout={{ enter: 240, exit: 160 }} unmountOnExit>
            <Stack className="km-admin-active-filters" direction="row" spacing={0.75} useFlexGap sx={{ pt: 1.5, flexWrap: "wrap", alignItems: "center" }}>
              {activeFilterChips.map((chip) => (
                <Chip key={chip.key} className="km-admin-filter-chip" size="small" label={chip.label} onDelete={chip.remove} deleteIcon={<X size={14} />} />
              ))}
              <Button color="error" size="small" startIcon={<FilterOff size={16} />} onClick={() => { setRegions([]); setGroups([]); setSearch(""); }}>
                {t("billing.actions.clearAll")}
              </Button>
            </Stack>
          </Collapse>
        </AdminListFiltersBar>

        {loading && !data ? (
          <Box sx={{ p: 2 }}><Skeleton height={240} /></Box>
        ) : filteredItems.length === 0 ? (
          <Box className="km-admin-list-empty">
            {items.length === 0 ? t("billing.renewal.emptyMonth", { month: data?.month || month }) : t("billing.empty.servers")}
          </Box>
        ) : (
          <>
            <Box sx={{ display: { xs: "none", md: "block" } }} className="admin-responsive-table-wrap overflow-x-auto">
              <Table container={false} className="admin-responsive-table min-w-[980px] table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[56px]">
                      <Checkbox
                        size="small"
                        checked={allVisibleSelected}
                        indeterminate={someVisibleSelected}
                        onChange={toggleAllVisible}
                        slotProps={{ input: { "aria-label": t("billing.renewal.selectAll") } }}
                      />
                    </TableHead>
                    <TableHead className="w-[220px]">{t("billing.table.server")}</TableHead>
                    <TableHead className="w-[155px]">{t("billing.renewal.table.cyclePrice")}</TableHead>
                    <TableHead className="w-[205px]">{t("billing.renewal.table.dueDate")}</TableHead>
                    <TableHead className="w-[140px]">{t("billing.renewal.table.payable")}</TableHead>
                    <TableHead className="w-[100px]">{t("billing.renewal.table.decision")}</TableHead>
                    <TableHead className="w-[104px] text-right">{t("billing.table.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => {
                    const willRenew = !excluded.has(item.client);
                    return (
                      <TableRow
                        key={item.client}
                        style={{ opacity: willRenew ? 1 : 0.58 }}
                      >
                        <TableCell>
                          <Checkbox
                            size="small"
                            checked={willRenew}
                            onChange={() => toggleItem(item.client)}
                            slotProps={{ input: { "aria-label": item.name || item.client } }}
                          />
                        </TableCell>
                        <TableCell>
                          <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", minWidth: 0 }}>
                            <Box className="admin-node-country-flag" sx={{ flexShrink: 0, lineHeight: 0 }}>
                              {item.region ? <Flag flag={item.region} compact /> : <Server size={17} />}
                            </Box>
                            <Box sx={{ minWidth: 0 }}>
                              <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{item.name || item.client}</Typography>
                              <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>{item.group || t("billing.status.noGroup")}</Typography>
                            </Box>
                          </Stack>
                        </TableCell>
                        <TableCell>
                          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                            <Typography sx={{ fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
                              {formatBillingMoney(item.original_amount, item.original_currency)}
                            </Typography>
                            {item.renewal_count > 1 ? (
                              <Badge color="blue">×{item.renewal_count}</Badge>
                            ) : null}
                          </Stack>
                          <Typography color="text.secondary" sx={{ fontSize: 12 }}>
                            {billingCycleLabel(t, item.billing_cycle_days)} · {billingCurrencySymbol(item.original_currency)}
                          </Typography>
                        </TableCell>
                        <TableCell>{renderDueCell(item)}</TableCell>
                        <TableCell>
                          {item.pending_fx ? (
                            <Badge color="orange">{t("billing.status.pendingFx")}</Badge>
                          ) : (
                            <Typography
                              sx={{
                                fontSize: 14,
                                fontWeight: willRenew ? 600 : 400,
                                fontVariantNumeric: "tabular-nums",
                                textDecoration: willRenew ? "none" : "line-through",
                                color: willRenew ? "text.primary" : "text.secondary",
                              }}
                            >
                              {formatBillingMoney(item.total_converted_amount, currency)}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge color={willRenew ? "green" : "gray"}>
                            {willRenew ? t("billing.renewal.willRenew") : t("billing.renewal.skipRenew")}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            component={Link}
                            to={`/admin/servers/${item.client}?tab=billing`}
                            size="small"
                            data-text-action="true"
                          >
                            {t("billing.renewal.manage")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>

            <Stack spacing={1.25} sx={{ display: { xs: "flex", md: "none" }, p: 1.25 }}>
              {filteredItems.map((item) => {
                const willRenew = !excluded.has(item.client);
                return (
                  <Paper
                    key={item.client}
                    variant="outlined"
                    sx={{ borderRadius: "8px", overflow: "hidden", borderColor: "divider", opacity: willRenew ? 1 : 0.62 }}
                  >
                    <Stack direction="row" spacing={1} sx={{ p: 1.25, alignItems: "center", bgcolor: "action.hover" }}>
                      <Checkbox
                        size="small"
                        checked={willRenew}
                        onChange={() => toggleItem(item.client)}
                        sx={{ p: 0.5 }}
                      />
                      <Box className="admin-node-country-flag" sx={{ flexShrink: 0, lineHeight: 0 }}>
                        {item.region ? <Flag flag={item.region} compact /> : <Server size={17} />}
                      </Box>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{item.name || item.client}</Typography>
                        <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>{item.group || t("billing.status.noGroup")}</Typography>
                      </Box>
                      <Badge color={willRenew ? "green" : "gray"}>
                        {willRenew ? t("billing.renewal.willRenew") : t("billing.renewal.skipRenew")}
                      </Badge>
                    </Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                      <Box sx={{ p: 1.25, borderTop: 1, borderRight: 1, borderColor: "divider" }}>
                        <Typography color="text.secondary" sx={{ mb: 0.35, fontSize: 11.5 }}>{t("billing.renewal.table.cyclePrice")}</Typography>
                        <Typography sx={{ fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
                          {formatBillingMoney(item.original_amount, item.original_currency)}
                          {item.renewal_count > 1 ? ` ×${item.renewal_count}` : ""}
                        </Typography>
                        <Typography color="text.secondary" sx={{ fontSize: 11.5 }}>{billingCycleLabel(t, item.billing_cycle_days)}</Typography>
                      </Box>
                      <Box sx={{ p: 1.25, borderTop: 1, borderColor: "divider" }}>
                        <Typography color="text.secondary" sx={{ mb: 0.35, fontSize: 11.5 }}>{t("billing.renewal.table.payable")}</Typography>
                        <Typography
                          sx={{
                            fontSize: 14,
                            fontWeight: willRenew ? 600 : 400,
                            fontVariantNumeric: "tabular-nums",
                            textDecoration: willRenew ? "none" : "line-through",
                          }}
                        >
                          {item.pending_fx ? t("billing.status.pendingFx") : formatBillingMoney(item.total_converted_amount, currency)}
                        </Typography>
                      </Box>
                      <Box sx={{ p: 1.25, borderTop: 1, borderRight: 1, borderColor: "divider", gridColumn: "1 / span 2" }}>
                        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                          <Box>
                            <Typography color="text.secondary" sx={{ mb: 0.35, fontSize: 11.5 }}>{t("billing.renewal.table.dueDate")}</Typography>
                            {renderDueCell(item)}
                          </Box>
                          <Button
                            component={Link}
                            to={`/admin/servers/${item.client}?tab=billing`}
                            size="small"
                            data-text-action="true"
                          >
                            {t("billing.renewal.manage")}
                          </Button>
                        </Stack>
                      </Box>
                    </Box>
                  </Paper>
                );
              })}
            </Stack>
          </>
        )}
      </AdminListShell>
    </Stack>
  );
}
