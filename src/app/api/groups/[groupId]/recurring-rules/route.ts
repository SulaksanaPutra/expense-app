import { NextResponse } from "next/server";

const GONE_RESPONSE = {
  error: "Recurring rules were removed in LedgerSplit v2.",
  code: "GONE",
};

export async function GET() {
  return NextResponse.json(GONE_RESPONSE, { status: 410 });
}

export async function POST() {
  return NextResponse.json(GONE_RESPONSE, { status: 410 });
}
