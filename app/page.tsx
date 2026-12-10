import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");

  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <div className="eyebrow">Recruiting now / free</div>
          <h1>Learn Python one classified mission at a time.</h1>
          <p className="lead">
            Every lesson is a mission: crack a vault, launch a rocket, defuse a bomb. You write the Python, the tests
            tell you what's still locked, and the payoff is built from your own code.
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/signup">Join the Agency</Link>
            <Link className="btn" href="/login">I already have an account</Link>
          </div>
        </div>
        <div className="terminal" aria-label="Example of a finished mission in the terminal">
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
        <div className="step">
          <div className="n">STEP 01</div>
          <h3>Download a mission</h3>
          <p>Each mission is a small folder of Python files, issued to you and stamped with your agent number.</p>
        </div>
        <div className="step">
          <div className="n">STEP 02</div>
          <h3>Crack it in Python</h3>
          <p>Fill in the blanks in main.py. The tests give friendly hints until every lock opens.</p>
        </div>
        <div className="step">
          <div className="n">STEP 03</div>
          <h3>Report your debrief code</h3>
          <p>When every test passes you get a code that only works for you. Enter it here to log the mission and rank up.</p>
        </div>
      </section>
    </div>
  );
}
