import Link from "next/link";
import { getI18n } from "@/lib/i18n/server.ts";

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">404</div>
      <h1>{t.common.notFoundTitle}</h1>
      <p className="muted">{t.common.notFoundText}</p>
      <Link className="btn" href="/dashboard">{t.common.backToDashboard}</Link>
    </div>
  );
}
