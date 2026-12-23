import { useEffect } from 'react';
import { useRealtimeKitClient } from '@cloudflare/realtimekit-react';
import { RtkMeeting } from '@cloudflare/realtimekit-react-ui';

/**
 * The RealtimeKit call UI. Loaded lazily by CallButton: the SDK is large and
 * only members who start a call should download it.
 */
export default function CallRoom({ authToken, onLeft }: { authToken: string; onLeft: () => void }) {
  const [meeting, initMeeting] = useRealtimeKitClient();

  useEffect(() => {
    // Camera and microphone start off; the setup screen lets people opt in.
    initMeeting({ authToken, defaults: { audio: false, video: false } });
  }, [authToken, initMeeting]);

  useEffect(() => {
    if (!meeting) return;
    const handler = () => onLeft();
    meeting.self.on('roomLeft', handler);
    return () => {
      meeting.self.off('roomLeft', handler);
    };
  }, [meeting, onLeft]);

  return <RtkMeeting mode="fill" meeting={meeting} showSetupScreen leaveOnUnmount />;
}
