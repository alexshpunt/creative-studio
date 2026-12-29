// Agent Creative Studio shows this page as /?studio=THEME#NAME, and the controls take the look of the studio from its own file.
// The page writes the link itself, so the browser waits for the file before it draws or starts the viewer. Without the file, the page keeps its own look.
// With parts=here the files of the studio are at the own address: an app that runs this server itself puts them there.
{
  const query = new URLSearchParams(location.search), theme = query.get('studio'), studio = location.ancestorOrigins?.[0], page = document.documentElement;
  const isLocal = studio && ['localhost', '127.0.0.1'].includes(new URL(studio).hostname);
  const styles = query.get('parts') === 'here' ? '/studio/viewer.css' : isLocal && `${studio}/viewer.css`;
  if (theme && styles) {
    Object.assign(page.dataset, { look: 'studio', theme });
    document.write(`<link rel="stylesheet" href="${styles}" onerror="delete document.documentElement.dataset.look">`);
  }
}
