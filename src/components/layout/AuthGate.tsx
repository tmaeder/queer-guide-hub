/**
 * AuthGate — Reusable authentication gate.
 *
 * Shows a solid-surface sign-in prompt when user is not authenticated.
 * Renders children when authenticated.
 */

import React from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Lock } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useLocation } from 'react-router';

interface AuthGateProps {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export const AuthGate = ({
  title,
  description = 'Please sign in to access this feature.',
  children,
}: AuthGateProps) => {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return (
      <div className="container mx-auto py-8">
        <div className="bg-card shadow-soft text-center p-8 sm:p-12">
          <Lock size={48} style={{ margin: '0 auto 16px' }} className="text-muted-foreground" />
          <h4 className="text-3xl font-bold mb-2">{title}</h4>
          <p className="text-muted-foreground mb-6 max-w-md mx-auto">{description}</p>
          <Button asChild>
            <LocalizedLink to="/auth" state={{ from: `${location.pathname}${location.search}` }}>
              Sign In
            </LocalizedLink>
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
