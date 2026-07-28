import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const start = performance.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
    const durationMs = Math.round(performance.now() - start);

    return NextResponse.json({
      status: "healthy",
      checks: {
        database: { status: "up", latencyMs: durationMs },
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const durationMs = Math.round(performance.now() - start);
    const message = err instanceof Error ? err.message : "Unknown database error";

    return NextResponse.json(
      {
        status: "unhealthy",
        checks: {
          database: { status: "down", latencyMs: durationMs, error: message },
        },
        timestamp: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}
