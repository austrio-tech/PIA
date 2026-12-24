import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { getI18n } from "@/lib/i18n/server.ts";

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  const t = (await getI18n()).t.home;

  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <div className="eyebrow">{t.eyebrow}</div>
          <h1>{t.title}</h1>
          <p className="lead">
            {t.lead}
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/signup">{t.join}</Link>
            <Link className="btn" href="/login">{t.haveAccount}</Link>
          </div>
        </div>
        <div className="terminal" dir="ltr" lang="en" aria-label={t.terminalLabel}>
          <div className="terminal-bar"><i /><i /><i /></div>
          <pre>
            <span className="t-dim">$ python -m pytest -v</span>{"\n"}
            test_main.py::test_lock1_agent_name <span className="t-ok">PASSED</span>{"\n"}
            test_main.py::test_lock2_vault_code <span className="t-ok">PASSED</span>{"\n"}
            <span className="t-dim">...</span>{"\n"}
            test_main.py::test_lock7_final_key <span className="t-ok">PASSED</span>{"\n"}
            {"\n"}
            <span className="t-amb">============== PIA DEBRIEF ==============</span>{"\n"}
            {"  "}<span className="t-ok">MISSION 01 COMPLETE. Every test passed.</span>{"\n"}
            {"\n"}
            {"  "}Agent PIA-7K3QX, your DEBRIEF CODE is:{"\n"}
            {"\n"}
            {"        "}<span className="t-code">K7QM-2XRA</span>{"\n"}
          </pre>
        </div>
      </section>

      <section className="steps">
        {t.steps.map((step) => (
          <div className="step" key={step.n}>
            <div className="n">{step.n}</div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
