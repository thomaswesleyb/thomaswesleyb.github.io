import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('pages/Home.tsx'),
  route('about', 'pages/About.tsx'),
  route('work', 'pages/Work.tsx'),
  route('experience', 'pages/Experience.tsx'),
  route('contact', 'pages/Contact.tsx'),
  route('*', 'pages/NotFound.tsx'),
] satisfies RouteConfig;
