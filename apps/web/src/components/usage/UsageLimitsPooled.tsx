import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  paceRemainingPercent,
  remainingPercent,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import { T, useGT, useMessages } from "gt-react";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  MonitorIcon,
  NetworkIcon,
  TicketIcon,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ensureLocalApi } from "../../localApi";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ResetCreditDialog, barColor, usePaceMark, useResetCredit } from "./UsageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";

function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt("Account {initials}", { initials: accountInitials(email) })}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-3xs leading-none font-semibold"
      style={{ backgroundColor: `oklch(0.85 0.08 ${hue})`, color: `oklch(0.35 0.1 ${hue})` }}
    >
      {accountInitials(email)}
    </span>
  );
}

function AccountAvatar({
  account,
  className,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
}) {
  if (account.redeem) {
    return (
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={
          account.displayName ??
          providerClients.get(account.driver)?.label ??
          String(account.driver)
        }
        accentColor={account.accentColor}
        showBadge={Boolean(account.displayName)}
        indicatorBackground="var(--popover)"
        className={cn("size-5", className)}
        iconClassName="size-4 text-foreground/80"
      />
    );
  }
  return account.email ? <AccountChip email={account.email} /> : null;
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground tabular-nums">{children}</span>
    </div>
  );
}

function SegmentPopover({
  account,
  window,
  now,
  redeem,
  onRedeem,
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountAvatar account={account} />
          <span className="truncate">
            {account.displayName ?? providerClients.get(account.driver)?.label ?? account.driver}
          </span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt("Toggle account email visibility")}
            revealTooltip={gt("Click to reveal email")}
            hideTooltip={gt("Click to hide email")}
            className="w-fit"
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        {account.plan ? (
          <Row label={gt("Plan", { $context: "subscription plan" })}>{account.plan}</Row>
        ) : null}
        {where ? (
          <Row
            label={
              account.environments.length > 0
                ? gt("Signed in")
                : gt("Via", { $context: "signed in through a source" })
            }
          >
            {where}
          </Row>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row label={gt("Left", { $context: "remaining usage" })}>{remaining}%</Row>
        {window.resetsAt ? (
          <Row label={gt("Resets", { $context: "when the usage window resets" })}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt("Even pace")}>{gt("{timeLeft}% left by now", { timeLeft })}</Row>
        ) : null}
      </div>
      {choices.length > 0 && redeem ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt("Using…") : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every segment on the page shares one popover, so hovering or clicking another
 * segment moves it instead of opening a second one. The payload is the segment
 * it currently describes.
 */
type SegmentPayload = Omit<Parameters<typeof SegmentPopover>[0], "now" | "onRedeem">;
const SegmentPopoverContext = createContext<ReturnType<
  typeof PopoverCreateHandle<SegmentPayload>
> | null>(null);

function ActiveSegmentPopover({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: ReturnType<typeof PopoverCreateHandle<SegmentPayload>>;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: SegmentPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const available = pools.some((pool) =>
    displayLimitWindows(pool).some((window) =>
      window.members.some(
        (member) =>
          member.account.key === payload.account.key &&
          member.window.id === payload.window.id &&
          member.window.kind === payload.window.kind &&
          Boolean(member.account.redeem) === Boolean(payload.redeem),
      ),
    ),
  );
  // The trigger is gone, so the popup has nothing to anchor to: an exit transition would
  // slide it to the viewport origin. Unmount it outright, which also clears Base UI's
  // active-trigger bookkeeping so the segment can open again when it comes back.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popover handle and unmounts the Base UI popup before paint when its trigger is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <SegmentPopover
        {...payload}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

type AccountWindow = {
  readonly window: LimitPoolMember["window"];
  readonly label: string;
  readonly description: string | undefined;
};

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under
 * popovers, and the popover closes as the confirm opens.
 */
function RedeemableWindows({
  redeemAt,
  ...props
}: Omit<Parameters<typeof WindowRows>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <WindowRows redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" className="px-3 text-xs text-muted-foreground">
          {redeem.busy ? gt("Using reset credit…") : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function WindowRows({
  account,
  windows,
  redeem,
  color,
  now,
}: {
  readonly account: LimitAccount;
  readonly windows: readonly AccountWindow[];
  readonly redeem: SegmentPayload["redeem"];
  readonly color: string;
  readonly now: number;
}) {
  return windows.map(({ window, label, description }) => (
    <div key={`${window.kind}:${window.id}`}>
      <WindowRow payload={{ account, window, redeem }} label={label} color={color} now={now} />
      {description ? <p className="px-3 text-xs text-muted-foreground">{description}</p> : null}
    </div>
  ));
}

function WindowRow({
  payload,
  label,
  color,
  now,
}: {
  readonly payload: SegmentPayload;
  readonly label: string;
  readonly color: string;
  readonly now: number;
}) {
  const popover = use(SegmentPopoverContext) ?? undefined;
  const { account, window } = payload;
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const [barRef, paceMark] = usePaceMark(timeLeft);
  const m = useMessages();
  const gt = useGT();
  const resetsIn = formatResetsIn(window, now, m);
  const name = account.displayName ?? account.email?.split("@")[0] ?? account.driver;
  return (
    <PopoverTrigger
      handle={popover}
      payload={payload}
      openOnHover
      render={
        <button
          type="button"
          aria-label={[
            name,
            label,
            gt("{remaining}% left", { remaining }),
            resetsIn,
            timeLeft === null ? null : gt("{timeLeft}% of the window left", { timeLeft }),
          ]
            .filter(Boolean)
            .join(", ")}
          className="grid w-full cursor-pointer items-center gap-x-6 gap-y-2 rounded-lg px-3 py-2.5 text-start outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[popup-open]:bg-muted/40 @2xl/limits:grid-cols-[11rem_minmax(0,1fr)]"
        />
      }
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-sm text-foreground/80">{label}</span>
        <span
          className={cn(
            "text-2xl leading-none font-semibold tabular-nums",
            remaining <= 10 ? "text-destructive" : "text-foreground",
          )}
        >
          {gt("{remaining}% left", { remaining })}
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-1.5">
        <span ref={barRef} aria-hidden className="relative h-7 w-full">
          <span
            className="absolute inset-0 overflow-hidden rounded-md bg-foreground/8"
            style={paceMark?.gap}
          >
            <span
              className="absolute inset-y-0 left-0 rounded-md opacity-50"
              style={{ width: `${remaining}%`, backgroundColor: color }}
            />
          </span>
          {paceMark ? (
            <span
              className="absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
              style={paceMark.tick}
            />
          ) : null}
        </span>
        {resetsIn ? (
          <span className="text-xs text-muted-foreground tabular-nums">{resetsIn}</span>
        ) : null}
      </span>
    </PopoverTrigger>
  );
}

function AccountCard({
  account,
  windows,
  zeroSpendCap,
  now,
}: {
  readonly account: LimitAccount;
  readonly windows: readonly AccountWindow[];
  readonly zeroSpendCap: boolean;
  readonly now: number;
}) {
  const gt = useGT();
  const label = providerClients.get(account.driver)?.label ?? String(account.driver);
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const owner = account.displayName ?? account.email?.split("@")[0];
  const subscription = [owner ? label : null, account.plan].filter(Boolean).join(" · ");
  const rows = {
    account,
    windows,
    color: normalizeProviderAccentColor(account.accentColor) ?? barColor(account.driver),
    now,
  };
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/60 bg-card p-2">
      <div className="flex min-w-0 items-center gap-3 px-3 pt-2 pb-1">
        <ProviderInstanceIcon
          driverKind={account.driver}
          displayName={account.displayName ?? label}
          accentColor={account.accentColor}
          showBadge={Boolean(account.displayName)}
          indicatorBackground="var(--card)"
          className="size-6"
          iconClassName="size-5 text-foreground/80"
        />
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h3 className="max-w-full truncate text-base font-semibold text-foreground">
            {owner ?? label}
          </h3>
          <span className="text-sm text-muted-foreground">{subscription}</span>
          {account.email ? (
            <RedactedSensitiveText
              value={account.email}
              ariaLabel={gt("Toggle account email visibility")}
              revealTooltip={gt("Click to reveal email")}
              hideTooltip={gt("Click to hide email")}
              className="max-w-full truncate"
            />
          ) : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        {account.redeem ? (
          <RedeemableWindows redeemAt={account.redeem} {...rows} />
        ) : (
          <WindowRows redeem={null} {...rows} />
        )}
        {zeroSpendCap ? (
          <span className="px-3 py-1.5 text-xs text-muted-foreground">{gt("$0 cap")}</span>
        ) : null}
        {credits ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground tabular-nums">
            <TicketIcon className="size-3.5 shrink-0" aria-hidden />
            {gt(
              "{count, plural, one {{count} reset credit banked} other {{count} reset credits banked}}",
              { count: credits },
            )}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function AccountSection({
  source,
  pools,
  now,
}: {
  /** The hub the accounts come through, or null for accounts signed in on an environment. */
  readonly source: string | null;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const Icon = source === null ? MonitorIcon : NetworkIcon;
  return (
    <section className="@container/limits flex flex-col gap-3">
      <header className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-lg",
            source === null
              ? "bg-foreground/10 text-foreground"
              : "bg-info/15 text-info-foreground",
          )}
        >
          <Icon className="size-4.5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col">
          <h2 className="text-base font-semibold text-foreground">
            {source === null
              ? gt("Your accounts", { $context: "usage limits" })
              : gt("Proxy accounts", { $context: "usage limits" })}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {source ?? gt("Signed in directly, without a proxy")}
          </p>
        </div>
      </header>
      <ul className="flex flex-col gap-3">
        {pools.flatMap((pool) => {
          const windows = displayLimitWindows(pool);
          return pool.accounts
            .filter((account) => accountSource(account) === source)
            .map((account) => (
              <AccountCard
                key={account.key}
                account={account}
                windows={windows.flatMap((poolWindow) => {
                  const member = poolWindow.members.find(
                    (candidate) => candidate.account.key === account.key,
                  );
                  if (!member) return [];
                  const details =
                    pool.driver === "cursor"
                      ? cursorUsageWindowDetails(poolWindow.id, pool, m)
                      : undefined;
                  return [
                    {
                      window: member.window,
                      label: details?.label ?? poolWindow.label,
                      description: details?.description,
                    },
                  ];
                })}
                zeroSpendCap={windows.some(
                  (poolWindow) =>
                    poolWindow.kind === "monthly" &&
                    account.limits.zeroSpendCap === true &&
                    poolWindow.columns.some(
                      (column) => column.account.key === account.key && column.window === null,
                    ),
                )}
                now={now}
              />
            ));
        })}
      </ul>
    </section>
  );
}

function accountSource(account: LimitAccount): string | null {
  return account.environments.length > 0 ? null : (account.sourceLabel ?? "");
}

export function UsageLimitsPooled({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const [segmentPopover] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const segmentPopoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const sources = [...new Set(pools.flatMap((pool) => pool.accounts.map(accountSource)))].toSorted(
    (left, right) => Number(left !== null) - Number(right !== null),
  );
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  return (
    <div className="flex flex-col gap-10">
      {pools.length === 0 &&
      notices.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <SegmentPopoverContext value={segmentPopover}>
        {sources.map((source) => (
          <AccountSection
            key={source === null ? "own" : `proxy:${source}`}
            source={source}
            pools={pools}
            now={now}
          />
        ))}
      </SegmentPopoverContext>
      <Popover handle={segmentPopover} actionsRef={segmentPopoverActions}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentPopover
              handle={segmentPopover}
              actions={segmentPopoverActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.map((source) => (
        <section key={source.key} className="space-y-3 rounded-xl border p-4">
          <h2 className="text-sm font-medium">{source.label}</h2>
          {source.quotaAccounts?.map((account) => (
            <div key={account.id} className="space-y-1">
              <h3 className="text-sm font-medium">{account.label}</h3>
              {account.windows.map((window) => {
                const reset = formatResetsIn(window, now, m);
                return (
                  <div
                    key={window.id}
                    className="flex justify-between gap-3 text-sm text-muted-foreground"
                  >
                    <span>{window.label}</span>
                    <span>
                      {gt("{remaining}% left", { remaining: remainingPercent(window) })}
                      {reset ? ` · ${reset}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      {externalLinks.map((link) => (
        <section
          key={link.url}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {link.url === CHATGPT_USAGE_URL ? (
              <OpenAI className="size-5 shrink-0" aria-hidden="true" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-medium">{link.label}</h2>
              <p className="text-xs break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </p>
              {link.url === CHATGPT_USAGE_URL ? (
                <p className="text-xs text-muted-foreground">
                  <T>View usage in ChatGPT with your connected account.</T>
                </p>
              ) : link.message ? (
                <p className="max-w-xl text-xs text-muted-foreground">{link.message}</p>
              ) : null}
            </div>
          </div>
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
          >
            {gt("Manage usage")}
            <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </section>
      ))}
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
