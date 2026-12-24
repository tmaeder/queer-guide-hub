import { useEffect, useRef } from 'react';
import { useRealtimeKitClient } from '@cloudflare/realtimekit-react';
import { RtkMeeting } from '@cloudflare/realtimekit-react-ui';
import { provideRtkDesignSystem } from '@cloudflare/realtimekit-ui';
import { siteDesignTokens } from './callDesignTokens';

/**
 * The RealtimeKit call UI. Loaded lazily by CallButton: the SDK is large and
 * only members who start a call should download it.
 */
export default function CallRoom({ authToken, onLeft }: { authToken: string; onLeft: () => void }) {
  const [meeting, initMeeting] = useRealtimeKitClient();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // No setup screen: the name comes from the profile and cannot be edited.
    // It is a video call: camera and mic start on (the browser asks for
    // permission first); both can be turned off from the control bar.
    initMeeting({ authToken, defaults: { audio: true, video: true } });
  }, [authToken, initMeeting]);

  // The kit's own design system loads Inter from Google Fonts, which our CSP
  // blocks. It is turned off below; our tokens apply to this container only.
  useEffect(() => {
    if (containerRef.current) provideRtkDesignSystem(containerRef.current, siteDesignTokens());
  }, []);

  useEffect(() => {
    if (!meeting) return;
    const handler = () => onLeft();
    meeting.self.on('roomLeft', handler);
    return () => {
      meeting.self.off('roomLeft', handler);
    };
  }, [meeting, onLeft]);

  return (
    <div ref={containerRef} className="h-full">
      <RtkMeeting
        mode="fill"
        meeting={meeting}
        showSetupScreen={false}
        applyDesignSystem={false}
        leaveOnUnmount
      />
    </div>
  );
}
