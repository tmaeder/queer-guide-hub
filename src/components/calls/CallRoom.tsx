import { useEffect, useMemo } from 'react';
import { useRealtimeKitClient } from '@cloudflare/realtimekit-react';
import { RtkMeeting } from '@cloudflare/realtimekit-react-ui';
import { createDefaultConfig } from '@cloudflare/realtimekit-ui';
import { siteDesignTokens } from './callDesignTokens';

/**
 * The RealtimeKit call UI. Loaded lazily by CallButton: the SDK is large and
 * only members who start a call should download it.
 */
export default function CallRoom({ authToken, onLeft }: { authToken: string; onLeft: () => void }) {
  const [meeting, initMeeting] = useRealtimeKitClient();

  // The kit's default and preset configs name Inter as a Google Font, which
  // our CSP blocks, and the kit applies config tokens even with
  // applyDesignSystem off. So the UI gets the kit's own default layout with
  // our tokens instead, and does not rebuild the config from the preset.
  const config = useMemo(
    () => ({ ...createDefaultConfig(), designTokens: siteDesignTokens() }),
    [],
  );

  useEffect(() => {
    // No setup screen: the name comes from the profile and cannot be edited.
    // It is a video call: camera and mic start on (the browser asks for
    // permission first); both can be turned off from the control bar.
    initMeeting({ authToken, defaults: { audio: true, video: true } });
  }, [authToken, initMeeting]);

  useEffect(() => {
    if (!meeting) return;
    const handler = () => onLeft();
    meeting.self.on('roomLeft', handler);
    return () => {
      meeting.self.off('roomLeft', handler);
    };
  }, [meeting, onLeft]);

  return (
    <RtkMeeting
      mode="fill"
      meeting={meeting}
      config={config}
      loadConfigFromPreset={false}
      showSetupScreen={false}
      leaveOnUnmount
    />
  );
}
