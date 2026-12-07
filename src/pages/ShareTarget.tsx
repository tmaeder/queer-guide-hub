import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { firstUrl } from '@/lib/sharedFiles';

/**
 * Handles incoming shares from the Web Share Target API (GET form; the
 * service worker turns POST shares into this, and handles shared files
 * itself). A shared link opens the scanner, which reads the page and fills
 * in a submission. Plain text without a link goes to search.
 */
export default function ShareTarget() {
  const [params] = useSearchParams();
  const navigate = useLocalizedNavigate();

  useEffect(() => {
    const url = params.get('url') || '';
    const text = params.get('text') || '';
    const title = params.get('title') || '';

    const link = firstUrl(url, text, title);
    if (link) {
      navigate(`/submit/scan?url=${encodeURIComponent(link)}`, { replace: true });
      return;
    }

    const query = (title || text).trim();
    if (query) {
      navigate(`/search?q=${encodeURIComponent(query)}`, { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [params, navigate]);

  return null;
}
