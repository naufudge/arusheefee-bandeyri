// Runs once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTeamsNotifications } = await import("@/server/lib/teams-notify");
    startTeamsNotifications();
  }
}
