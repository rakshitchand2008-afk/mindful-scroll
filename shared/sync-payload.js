export function toSyncSqlPayload(payload) {
  if (!payload || !Array.isArray(payload.sessions) || !Array.isArray(payload.activities)) {
    return { sessions: [], activities: [] };
  }

  return {
    sessions: payload.sessions.map((session) => ({
      id: session.id,
      started_at: session.startedAt,
      ended_at: session.endedAt,
      last_active_at: session.lastActiveAt,
      active_ms: session.activeMs,
      updated_at: session.updatedAt,
    })),
    activities: payload.activities.map((activity) => ({
      id: activity.id,
      session_id: activity.sessionId,
      surface: activity.surface,
      content_id: activity.contentId,
      playback_ms: activity.playbackMs,
      started_at: activity.startedAt,
      ended_at: activity.endedAt,
      updated_at: activity.updatedAt,
    })),
  };
}
