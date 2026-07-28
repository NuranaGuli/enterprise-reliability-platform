export default function DashboardLoading() {
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: "var(--gk-void)" }}
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className="h-8 w-8 rounded-full animate-spin"
          style={{
            border: "3px solid var(--gk-border)",
            borderTopColor: "var(--gk-accent)",
          }}
        />
        <p className="text-sm" style={{ color: "var(--gk-muted)" }}>
          Loading vault…
        </p>
      </div>
    </div>
  );
}
