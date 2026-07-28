import Link from "next/link";

export default function NotFound() {
  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: "var(--gk-void)" }}
    >
      <div
        className="w-full max-w-md rounded-2xl p-8 text-center"
        style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
      >
        <div className="text-4xl mb-4">🔑</div>
        <h1 className="text-lg font-bold text-white mb-2">404 — Key not found</h1>
        <p className="text-sm mb-6" style={{ color: "var(--gk-muted)" }}>
          This page doesn&apos;t exist in the vault.
        </p>
        <Link
          href="/login"
          className="inline-block px-5 py-2.5 rounded-lg text-sm font-bold text-white"
          style={{ background: "var(--gk-accent)" }}
        >
          Back to login
        </Link>
      </div>
    </div>
  );
}
