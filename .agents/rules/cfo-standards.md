---
trigger: always_on
description: Permanent Wealth Catalyst CFO engineering, security, UI theming, formatting, and verification standards.
---

# Wealth Catalyst CFO Standards

Follow these permanent rules for every change in this repository:

1. **No Fabricated Metrics or Accuracy Scores**: Never fabricate, hardcode, or simulate actuals, accuracy scores, or KPIs. Forecast accuracy must come from historical walk-forward backtesting on completed months.
2. **Server-Side Auth & Tenant Data**: Never trust client-supplied financial snapshots in server endpoints (`/api/chat`); always authenticate with Supabase and read tenant data server-side.
3. **Semantic Theme Tokens**: Use semantic CSS variables (`text-primary`, `text-success`, `text-warning`, `text-destructive`, `text-foreground`) instead of hardcoded Tailwind light/dark-breaking colors like `text-amber-300` or `text-emerald-400`.
4. **Profile-Aware Currency & Date Formatting**: Use `formatCurrency` and `formatDate` with the business profile's currency instead of hardcoding `₹` or `en-IN`.
5. **Mandatory Typecheck & Test Verification**: Before finishing any code change, run `npx tsc --noEmit` and relevant tests and report exact output.
