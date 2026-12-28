// kstudiolabs carries labs only. The mascot lives on its own project now.
export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);
  if (url.pathname === '/mascot' || url.pathname.startsWith('/mascot/')) {
    return new Response('Not here. The lab is at https://kstudiolabs.pages.dev/', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  return next();
}
