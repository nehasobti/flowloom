import { cookies } from "next/headers";
import { logoutToInviteAction } from "@/app/auth/actions";
import { acceptInvitationAction } from "@/app/workspaces/actions";
import { getMe } from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import { InviteAcceptView } from "./InviteAcceptView";

export default async function InvitePage() {
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  let isSignedIn = false;
  let displayName: string | undefined;

  if (accessToken) {
    const me = await getMe(accessToken);
    if (me.kind === "ok") {
      isSignedIn = true;
      displayName = me.data.displayName;
    }
  }

  return (
    <InviteAcceptView
      isSignedIn={isSignedIn}
      displayName={displayName}
      acceptAction={acceptInvitationAction}
      logoutAction={logoutToInviteAction}
    />
  );
}
