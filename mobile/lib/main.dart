import 'dart:async';
import 'dart:convert';
import 'buddy_tile.dart';
import 'desk_controls.dart';
import 'page_fade.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

void main() { WidgetsFlutterBinding.ensureInitialized(); runApp(const DeskApp()); }
class DeskApp extends StatelessWidget {
 const DeskApp({super.key});
 @override Widget build(BuildContext context) => MaterialApp(title:'Desk Buddy',debugShowCheckedModeBanner:false,theme:ThemeData(brightness:Brightness.dark,colorSchemeSeed:const Color(0xFFB7F66B),scaffoldBackgroundColor:const Color(0xFF0C141C),useMaterial3:true,pageTransitionsTheme:const PageTransitionsTheme(builders:{TargetPlatform.android:DeskPageFade(),TargetPlatform.iOS:DeskPageFade()})),home:const ControllerPage());
}
class ControllerPage extends StatefulWidget {
 const ControllerPage({super.key, this.httpClient});
 final http.Client? httpClient;
 @override State<ControllerPage> createState()=>_ControllerState();
}
class _ControllerState extends State<ControllerPage> with WidgetsBindingObserver {
 final server=TextEditingController(text:'https://deskbuddies.duckdns.org'),username=TextEditingController(),password=TextEditingController(),message=TextEditingController(),label=TextEditingController(),color=TextEditingController(text:'#F59E0B');
 final storage=const FlutterSecureStorage();late final http.Client client;
 Map<String,dynamic>? state;List<dynamic> statuses=[],buddies=[];String csrf='',buddyInfo='';bool buddiesLoading=false;DateTime? buddiesCheckedAt;Timer? timer;bool refreshing=false,mutating=false,active=true;String? connectedBase,sessionToken;int generation=0;String info='Sign in with your shared project login.';bool passwordVisible=false,messageDirty=false;int messageVersion=0,writeVersion=0;String messageInfo='';
 @override void initState(){super.initState();client=widget.httpClient??http.Client();WidgetsBinding.instance.addObserver(this);restore();timer=Timer.periodic(const Duration(seconds:2),(_){if(active)refresh();});}
 Future<void> restore()async{try{final base=await storage.read(key:'server'),token=await storage.read(key:'session'),name=await storage.read(key:'username');await storage.delete(key:'key');if(!mounted)return;server.text=base??server.text;username.text=name??'';if(base!=null&&token!=null){connectedBase=validateBase(base);sessionToken=token;final session=await api('/auth/session');csrf=session['csrf'] as String;await refresh();}}catch(e){if(mounted)setState(()=>info='Please sign in again.');}}
 String validateBase(String raw){final u=Uri.tryParse(raw.trim());if(u==null||u.host.isEmpty||u.userInfo.isNotEmpty||u.hasQuery||u.hasFragment||!['','/'].contains(u.path)||!(u.scheme=='https'||(kDebugMode&&u.scheme=='http')))throw Exception('Use an HTTPS server origin. HTTP is available only in debug builds.');return u.origin;}
 Future<dynamic> api(String path,{String method='GET',Map<String,dynamic>? body})async{
  if(connectedBase==null)throw Exception('Connect first.');
  final req=http.Request(method,Uri.parse('$connectedBase/api$path'));req.headers.addAll({if(sessionToken!=null)'Authorization':'Bearer $sessionToken','Content-Type':'application/json','X-Desk-Client':'mobile',if(csrf.isNotEmpty)'X-CSRF-Token':csrf});if(body!=null)req.body=jsonEncode(body);
  final response=await http.Response.fromStream(await client.send(req).timeout(const Duration(seconds:10))).timeout(const Duration(seconds:10));final data=jsonDecode(response.body);if(response.statusCode>=400){if(response.statusCode==401&&path!='/auth/login'){sessionToken=null;generation++;await storage.delete(key:'session');if(mounted)setState(()=>state=null);}throw Exception(data['error']??'Server request failed');}return data;
 }
 Future<void> connect()async{if(mutating||refreshing)return;try{final base=validateBase(server.text);if(username.text.trim().isEmpty||password.text.isEmpty)throw Exception('Enter your project username and password.');connectedBase=base;sessionToken=null;generation++;if(mounted)setState(()=>state=null);final session=await api('/auth/login',method:'POST',body:{'username':username.text.trim(),'password':password.text,'remember':true});sessionToken=session['token'] as String;csrf=session['csrf'] as String;buddies=[];buddiesCheckedAt=null;password.clear();passwordVisible=false;messageDirty=false;messageInfo='';message.clear();await storage.write(key:'server',value:base);await storage.write(key:'session',value:sessionToken);await storage.write(key:'username',value:session['username'] as String);await refresh(throwErrors:true);}catch(e){if(mounted)setState(()=>info=e.toString());}}
 Future<void> refresh({bool throwErrors=false})async{if(connectedBase==null||sessionToken==null||refreshing||mutating)return;refreshing=true;final current=generation,version=writeVersion;try{final result=await Future.wait([api('/state'),api('/statuses')]);if(!mounted||current!=generation||version!=writeVersion||mutating)return;setState((){state=Map<String,dynamic>.from(result[0]);if(!messageDirty)message.text=(state!['manualMessage']??state!['message']??'') as String;statuses=List<dynamic>.from(result[1]);info='Signed in · shared project';});await refreshBuddies();}catch(e){if(mounted)setState(()=>info='Disconnected: $e');if(throwErrors)rethrow;}finally{refreshing=false;}}
 Future<bool> change(String path,{String method='POST',Map<String,dynamic>? body})async{if(mutating){if(mounted)setState(()=>info='A change is being saved. Please try again in a moment.');return false;}mutating=true;writeVersion++;try{await api(path,method:method,body:body??{});if(mounted)setState(()=>info='Saved to the shared server.');return true;}catch(e){if(mounted)setState(()=>info=e.toString());return false;}finally{mutating=false;await refresh();}}
 Future<void> sendMessage()async{if(mutating)return;final value=message.text,version=messageVersion,current=generation;setState(()=>messageInfo='Saving…');final saved=await change('/state/message',method:'PUT',body:{'message':value});if(!mounted||current!=generation)return;setState((){if(saved&&version==messageVersion){messageDirty=false;messageInfo='Message saved';}else{messageInfo=saved?'Unsaved changes':'Not saved · try again';}});if(saved&&!messageDirty)await refresh();}
 Future<void> forget()async{if(sessionToken!=null){try{await api('/auth/logout',method:'POST',body:{});}catch(e){if(sessionToken!=null){if(mounted)setState(()=>info='Could not sign out. Check your connection and retry.');return;}}}generation++;sessionToken=null;csrf='';buddies=[];buddiesCheckedAt=null;await storage.delete(key:'session');if(!mounted)return;setState((){state=null;statuses=[];password.clear();passwordVisible=false;message.clear();messageDirty=false;messageInfo='';info='Signed out on this device.';});}
 Future<void> refreshBuddies({bool force=false})async{
  if(buddiesLoading||sessionToken==null||(!force&&buddiesCheckedAt!=null&&DateTime.now().difference(buddiesCheckedAt!).inSeconds<5))return;
  final current=generation;buddiesLoading=true;buddiesCheckedAt=DateTime.now();
  try{final result=await api('/devices');if(!mounted||current!=generation)return;setState((){buddies=List<dynamic>.from(result['devices']);buddyInfo='';});}
  catch(e){if(mounted&&current==generation)setState(()=>buddyInfo='Could not load buddies. Check the connection and device-pairing server version.');}finally{buddiesLoading=false;}
 }
 String buddyIdentity(dynamic buddy)=>buddyUuidSuffix(Map<String,dynamic>.from(buddy as Map));
 String buddyStatus(dynamic buddy){if(buddy['revoked_at']!=null)return 'Removed · access revoked';if((buddy['expires_at'] as num).toInt()<=DateTime.now().millisecondsSinceEpoch)return 'Credential expired';return buddy['online']==true?'Online':'Offline';}
 Future<void> renameBuddy(dynamic buddy)async{
  final current=generation,controller=TextEditingController(text:buddy['name'] as String);
  final value=await showDialog<String>(context:context,builder:(c)=>AlertDialog(title:const Text('Rename buddy'),content:TextField(controller:controller,maxLength:40,decoration:const InputDecoration(labelText:'Device name')),actions:[TextButton(onPressed:()=>Navigator.pop(c),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,controller.text.trim()),child:const Text('Save'))]));
  controller.dispose();if(value==null||value.isEmpty||!mounted||current!=generation)return;
  buddiesCheckedAt=null;await change('/devices/${Uri.encodeComponent(buddy['id'] as String)}',method:'PATCH',body:{'name':value});
 }
 Future<void> removeBuddy(dynamic buddy)async{
  final current=generation;
  final accepted=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Remove buddy?'),content:Text('Revoke access for ${buddy['name']} (Buddy ID · ${buddyIdentity(buddy)})? Its permanent identity will be retained.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Remove'))]));
  if(accepted!=true||!mounted||current!=generation)return;buddiesCheckedAt=null;await change('/devices/${Uri.encodeComponent(buddy['id'] as String)}',method:'DELETE');
 }
 Future<void> openBuddies()async{
 await refreshBuddies(force:true);if(!mounted)return;
 await Navigator.of(context).push<void>(MaterialPageRoute(builder:(routeContext)=>StatefulBuilder(builder:(context,update)=>Scaffold(appBar:AppBar(title:const Text('My Desk Buddies')),body:SafeArea(child:ListView(padding:const EdgeInsets.all(20),children:[
 const Text('Check each display’s connection and manage its access.'),const SizedBox(height:16),
 TextButton(onPressed:()async{await refreshBuddies(force:true);if(context.mounted)update((){});},child:const Text('Refresh device list')),
 if(buddyInfo.isNotEmpty)Text(buddyInfo),if(buddyInfo.isEmpty&&buddies.isEmpty)const Text('No Desk Buddies connected yet. Use the website to connect your physical display.'),
 for(final buddy in buddies)BuddyTile(buddy:Map<String,dynamic>.from(buddy as Map),onRename:()async{await renameBuddy(buddy);if(context.mounted)update((){});},onRemove:()async{await removeBuddy(buddy);if(context.mounted)update((){});})
 ]))))));
 }
 Future<void> scan()async{final result=await Navigator.of(context).push<String>(MaterialPageRoute(builder:(_)=>const ScanPage()));if(result==null||!mounted)return;try{final base=validateBase(result);final accepted=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Use this server?'),content:Text(base),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Use address'))]));if(accepted==true)server.text=base;}catch(e){setState(()=>info=e.toString());}}
 @override void didChangeAppLifecycleState(AppLifecycleState s){active=s==AppLifecycleState.resumed;if(active)refresh();}
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);timer?.cancel();client.close();for(final c in [server,username,password,message,label,color]){c.dispose();}super.dispose();}
 @override Widget build(BuildContext context){final s=state,st=s?['status'];
 return Scaffold(appBar:AppBar(title:const Text('Desk Buddy'),actions:[if(s!=null)TextButton(onPressed:openBuddies,child:const Text('My Desk Buddies'))]),body:SafeArea(child:ListView(padding:const EdgeInsets.all(20),children:[
 Text(info,semanticsLabel:info),const SizedBox(height:16),
 if(s==null)...[Text('Make room for focused work.',style:Theme.of(context).textTheme.headlineMedium),const SizedBox(height:12),const Text('Set your availability, share a message, and plan focused work from your phone. Connect a physical Desk Buddy to keep your desk in sync.'),const SizedBox(height:20)],
 ExpansionTile(title:const Text('Project sign-in'),initiallyExpanded:s==null,children:[TextField(controller:server,decoration:const InputDecoration(labelText:'HTTPS server URL'),keyboardType:TextInputType.url,autocorrect:false),TextField(controller:username,autofillHints:const [AutofillHints.username],autocorrect:false,decoration:const InputDecoration(labelText:'Username')),TextField(controller:password,obscureText:!passwordVisible,autofillHints:const [AutofillHints.password],autocorrect:false,enableSuggestions:false,decoration:InputDecoration(labelText:'Password',suffixIcon:IconButton(tooltip:passwordVisible?'Hide password':'Show password',icon:Icon(passwordVisible?Icons.visibility_off:Icons.visibility),onPressed:()=>setState(()=>passwordVisible=!passwordVisible))),onSubmitted:(_)=>connect()),Wrap(spacing:8,children:[FilledButton(onPressed:connect,child:const Text('Sign in')),OutlinedButton(onPressed:scan,child:const Text('Scan QR')),if(s!=null)TextButton(onPressed:forget,child:const Text('Sign out'))]),const Padding(padding:EdgeInsets.symmetric(vertical:12),child:Text('Use your team’s shared project login. QR fills the server address. Your password stays off the Desk Buddy.'))]),
 if(s!=null)...[
 DeskPreview(state:s),const SizedBox(height:20),Text('How’s your desk?',style:Theme.of(context).textTheme.titleLarge),const SizedBox(height:12),
 Wrap(spacing:8,runSpacing:8,children:statuses.map((item)=>ChoiceChip(label:Text(item['label'] as String),selected:item['id']==st['id'],side:BorderSide(color:deskColor(item['color'] as String),width:1),onSelected:(_)=>change('/state/status',method:'PUT',body:{'statusId':item['id']}))).toList()),
 const SizedBox(height:20),TextField(controller:message,maxLength:40,maxLines:2,decoration:const InputDecoration(labelText:'Leave a message',hintText:'Add a message for your desk'),onChanged:(_)=>setState((){messageDirty=true;messageVersion++;messageInfo='Unsaved changes';})),
 Wrap(spacing:12,crossAxisAlignment:WrapCrossAlignment.center,children:[FilledButton(onPressed:sendMessage,child:const Text('Send message')),Text(messageInfo)]),
 const SizedBox(height:24),FocusControls(write:change,timerState:s['timerState'] as String),const SizedBox(height:20),StatusComposer(write:change,statuses:statuses),
 if(s['calendar'] is Map)...[const Divider(height:40),CalendarControls(calendar:Map<String,dynamic>.from(s['calendar'] as Map),source:s['source'] as String? ?? 'manual',write:change)],

 ]
 ])));
 }
}

class ScanPage extends StatefulWidget {const ScanPage({super.key});@override State<ScanPage> createState()=>_ScanState();}
class _ScanState extends State<ScanPage>{final controller=MobileScannerController();bool done=false;@override void dispose(){controller.dispose();super.dispose();}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Scan server QR')),body:MobileScanner(controller:controller,onDetect:(capture){if(done)return;for(final code in capture.barcodes){final value=code.rawValue;if(value!=null){done=true;Navigator.pop(context,value);break;}}}));}
