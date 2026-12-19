import { BASE_URL, GITHUB_URL, LINKEDIN_URL, SITE_TITLE } from '../site';

const PERSON = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: SITE_TITLE,
  alternateName: ['Wesley Bailey', 'Thomas Wesley Bailey', 'Thomas W. Bailey'],
  url: `${BASE_URL}/`,
  jobTitle: 'Technical geopolitical intelligence analyst',
  description:
    'Technical geopolitical intelligence analyst specializing in Russian and Eurasian ' +
    'security, open-source intelligence, and AI applications in national security.',
  affiliation: [
    {
      '@type': 'Organization',
      name: 'Center for Strategic and International Studies',
      url: 'https://www.csis.org/',
    },
    {
      '@type': 'CollegeOrUniversity',
      name: 'Johns Hopkins School of Advanced International Studies',
      url: 'https://sais.jhu.edu/',
    },
  ],
  alumniOf: {
    '@type': 'CollegeOrUniversity',
    name: 'Sewanee: The University of the South',
    url: 'https://new.sewanee.edu/',
  },
  knowsLanguage: ['en', 'ru'],
  knowsAbout: [
    'Open-source intelligence',
    'Russian and Eurasian security',
    'AI policy',
    'National security policy',
    'Software engineering',
  ],
  sameAs: [LINKEDIN_URL, GITHUB_URL],
};

// JSON.stringify does not escape "<", so a value containing "</script>" could end the tag early.
const PERSON_JSON = JSON.stringify(PERSON).replace(/</g, '\\u003c');

export function PersonSchema() {
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: PERSON_JSON }} />
  );
}
