import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import sql from "@/lib/database";
import { getSuperadminSession } from "@/lib/superadmin-auth";

export async function GET() {
  try {
    const superadminSession = await getSuperadminSession();
    if (superadminSession) {
      return NextResponse.json({
        authenticated: true,
        isSuperadmin: true,
        email: `superadmin:${superadminSession.superadminId}`,
        username: superadminSession.name,
      });
    }

    const cookieStore = await cookies();
    const cookie = cookieStore.get("user_email");

    if (!cookie?.value) {
      return NextResponse.json({ authenticated: false });
    }

    const email = cookie.value.trim().toLowerCase();

    // Check if user exists
    const [userResult] = await sql`
      SELECT * FROM user_get_role(${email});
    `;

    if (!userResult) {
      cookieStore.delete("user_email");
      return NextResponse.json({ authenticated: false });
    }

    // A logoff flag ends this session without treating the account as blacklisted.
    const [logoffResult] = await sql`
      SELECT get_user_logoff_status(${email}) AS logoff;
    `;

    const isLoggedOff = logoffResult?.logoff ?? false;

    if (isLoggedOff) {
      cookieStore.delete("user_email");
      return NextResponse.json({ authenticated: false, logoff: true });
    }

    const username = userResult.username ?? email.split("@")[0];

    return NextResponse.json({
      authenticated: true,
      email: email,
      username: username,
    });
  } catch (error) {
    console.error("Failed to check session:", error);
    return NextResponse.json(
      { error: "Failed to check session" },
      { status: 500 },
    );
  }
}
