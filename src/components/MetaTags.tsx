import { BASE_URL, SITE_TITLE } from '../site';

interface MetaTagsProps {
  title: string;
  description: string;
  path: string;
}

export function MetaTags({ title, description, path }: MetaTagsProps) {
  const fullTitle = `${title} | ${SITE_TITLE}`;
  const url = `${BASE_URL}${path}`;

  return (
    <>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <link rel="canonical" href={url} />
    </>
  );
}
