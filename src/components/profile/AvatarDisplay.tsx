import { useTranslation } from 'react-i18next';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { User } from '@/components/icons';
import { BigHead } from '@bigheads/core';
import type { AvatarConfig } from './avatarConfig';
import { generateAvatarUrl } from '@/lib/avatar';

interface AvatarDisplayProps {
  avatarUrl?: string;
  avatarConfig?: AvatarConfig;
  email?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const sizeStyles = {
  sm: { width: 32, height: 32 },
  md: { width: 40, height: 40 },
  lg: { width: 64, height: 64 },
  xl: { width: 104, height: 104 },
};

const sizePixels = {
  sm: 32,
  md: 40,
  lg: 64,
  xl: 104,
};

export const AvatarDisplay = ({
  avatarUrl,
  avatarConfig,
  email,
  size = 'md',
}: AvatarDisplayProps) => {
  const { t } = useTranslation();
  const initialsUrl = generateAvatarUrl(email, sizePixels[size]);
  const dims = sizeStyles[size];

  // Priority: avatarUrl > avatarConfig > initials > fallback
  if (avatarUrl) {
    return (
      <Avatar style={dims}>
        <>
          <AvatarImage
            src={avatarUrl}
            alt={t('profile.avatarAlt', { defaultValue: 'User avatar' })}
          />
          <AvatarFallback>
            <User size={16} />
          </AvatarFallback>
        </>
      </Avatar>
    );
  }

  if (avatarConfig) {
    return (
      <div style={dims}>
        <BigHead
          accessory={avatarConfig.accessory}
          body={avatarConfig.body}
          clothing={avatarConfig.clothing}
          clothingColor={avatarConfig.clothingColor}
          eyebrows={avatarConfig.eyebrows}
          eyes={avatarConfig.eyes}
          facialHair={avatarConfig.facialHair}
          graphic={avatarConfig.graphic}
          hair={avatarConfig.hair}
          hairColor={avatarConfig.hairColor}
          hat={avatarConfig.hat}
          hatColor={avatarConfig.hatColor}
          lashes={avatarConfig.lashes}
          lipColor={avatarConfig.lipColor}
          mask={avatarConfig.mask}
          mouth={avatarConfig.mouth}
          skinTone={avatarConfig.skinTone}
          circleColor={avatarConfig.circleColor}
        />
      </div>
    );
  }

  // Use initials avatar if email is available
  if (initialsUrl) {
    return (
      <Avatar style={dims}>
        <>
          <AvatarImage
            src={initialsUrl}
            alt={t('profile.avatarAlt', { defaultValue: 'User avatar' })}
          />
          <AvatarFallback>
            <User size={16} />
          </AvatarFallback>
        </>
      </Avatar>
    );
  }

  return (
    <Avatar style={dims}>
      <>
        <AvatarFallback>
          <User size={16} />
        </AvatarFallback>
      </>
    </Avatar>
  );
};
