// Run once with Node and Flutter on PATH. Generates official Android scaffolding.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('./',import.meta.url));process.chdir(dir);
const saved=new Map(['pubspec.yaml','lib/main.dart','analysis_options.yaml'].map(p=>[p,readFileSync(p)]));
if(!existsSync('android/gradlew')){
 const result=spawnSync('flutter',['create','--platforms=android','--org=edu.project','--project-name=smart_desk_mobile','--empty','--no-pub','.'],{stdio:'inherit',shell:process.platform==='win32'});
 for(const [p,data]of saved)writeFileSync(p,data);
 if(result.error||result.status!==0)throw Error('Install Flutter and Android tooling, then rerun bootstrap.');
}
const manifest='android/app/src/main/AndroidManifest.xml';let xml=readFileSync(manifest,'utf8');
if(!xml.includes('android.permission.INTERNET'))xml=xml.replace('<application','<uses-permission android:name="android.permission.INTERNET"/>\n<application');
if(!xml.includes('android.permission.CAMERA'))xml=xml.replace('<application','<uses-permission android:name="android.permission.CAMERA"/>\n<application');
if(!xml.includes('android:allowBackup='))xml=xml.replace('<application','<application android:allowBackup="false"');
if(!xml.includes('android:usesCleartextTraffic='))xml=xml.replace('<application','<application android:usesCleartextTraffic="false"');writeFileSync(manifest,xml);
mkdirSync('android/app/src/debug',{recursive:true});writeFileSync('android/app/src/debug/AndroidManifest.xml','<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"><uses-permission android:name="android.permission.INTERNET"/><application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic"/></manifest>');
const gradle='android/app/build.gradle.kts';if(existsSync(gradle)){let text=readFileSync(gradle,'utf8').replace(/minSdk = .*$/m,'minSdk = 23');writeFileSync(gradle,text);}
const result=spawnSync('flutter',['pub','get'],{stdio:'inherit',shell:process.platform==='win32'});process.exitCode=result.status??1;
