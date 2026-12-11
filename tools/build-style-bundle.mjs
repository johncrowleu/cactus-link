// Preserve CSS cascade exactly; source files remain independently editable.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../public');
export const styles=Object.freeze(["app.css", "v23-theme.css", "cactus-motion.css", "cactus-unified.css", "cactus-plus.css", "cactus-four.css", "cactus-six.css", "cactus-seven.css", "cactus-eight.css", "cactus-nine.css", "cactus-eleven.css", "cactus-twelve.css", "cactus-thirteen.css", "cactus-fourteen.css", "cactus-release.css", "cactus-ux.css", "cactus-architecture.css", "cactus-messenger.css", "cactus-design.css", "cactus-onboarding.css", "cactus-task-planning.css", "cactus-home.css", "cactus-notifications.css", "cactus-mobile.css", "cactus-analytics.css", "cactus-integrations.css", "cactus-navigation.css", "cactus-polish.css", "cactus-deep-blue.css", "cactus-evolution.css", "cactus-hr.css", "cactus-revision-analytics.css", "cactus-ux-52.css", "cactus-hd.css", "cactus-geometry.css", "cactus-glass-scene.css", "cactus-workspace-width.css", "cactus-ui-consistency.css", "cactus-revision-workspace.css", "cactus-workspace-browser.css", "cactus-interface-finish.css", "company-courses.css", "ai-chat.css", "cactus-workflow-66.css"]);
export async function styleBundle(){
 const sources=await Promise.all(styles.map(async name=>{
  const css=(await readFile(resolve(root,name),'utf8')).replaceAll('\r\n','\n');
  return `/* source: ${name} */\n${css}\n`;
 }));
 return sources.join('');
}
export async function buildStyles(){const content=await styleBundle(),path=resolve(root,'cactus-bundle.css');const old=await readFile(path,'utf8').catch(()=>null);if(old!==content)await writeFile(path,content);}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildStyles();
