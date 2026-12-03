import 'dart:async';
import 'dart:convert';
import 'buddy_tile.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

void main() { WidgetsFlutterBinding.ensureInitialized(); runApp(const DeskApp()); }
class DeskApp extends StatelessWidget {
 const DeskApp({super.key});
 @override Widget build(BuildContext context) => MaterialApp(title:'Desk Buddy',debugShowCheckedModeBanner:false,theme:ThemeData(brightness:Brightness.dark,colorSchemeSeed:const Color(0xFFB7F66B),useMaterial3:true),home:const ControllerPage());
}
class ControllerPage extends StatefulWidget {
 const ControllerPage({super.key});
 @override State<ControllerPage> createState()=>_ControllerState();
}
class _ControllerState extends State<ControllerPage> with WidgetsBindingObserver {
 final server=TextEditingController(text:'https://deskbuddies.duckdns.org'),username=TextEditingController(),password=TextEditingController(),message=TextEditingController(),label=TextEditingController(),color=TextEditingController(text:'#F59E0B');
 final storage=const FlutterSecureStorage();final client=http.Client();
 Map<String,dynamic>? state;List<dynamic> statuses=[],buddies=[];String csrf='',buddyInfo='';bool buddiesLoading=false;DateTime? buddiesCheckedAt;Timer? timer;bool refreshing=false,mutating=false,active=true;String? connectedBase,sessionToken;int generation=0;String info='Sign in with your shared project login.';int seconds=1500;
 @override void initState(){super.initState();WidgetsBinding.instance.addObserver(this);restore();timer=Timer.periodic(const Duration(seconds:2),(_){if(active)refresh();});}
 Future<void> restore()async{try{final base=await storage.read(key:'server'),token=await storage.read(key:'session'),name=await storage.read(key:'username');await storage.delete(key:'key');if(!mounted)return;server.text=base??server.text;username.text=name??'';if(base!=null&&token!=null){connectedBase=validateBase(base);sessionToken=token;final session=await api('/auth/session');csrf=session['csrf'] as String;await refresh();}}catch(e){if(mounted)setState(()=>info='Please sign in again.');}}
 String validateBase(String raw){final u=Uri.tryParse(raw.trim());if(u==null||u.host.isEmpty||u.userInfo.isNotEmpty||u.hasQuery||u.hasFragment||!['','/'].contains(u.path)||!(u.scheme=='https'||(kDebugMode&&u.scheme=='http')))throw Exception('Use an HTTPS server origin. HTTP is available only in debug builds.');return u.origin;}
 Future<dynamic> api(String path,{String method='GET',Map<String,dynamic>? body})async{
  if(connectedBase==null)throw Exception('Connect first.');
  final req=http.Request(method,Uri.parse('$connectedBase/api$path'));req.headers.addAll({if(sessionToken!=null)'Authorization':'Bearer $sessionToken','Content-Type':'application/json','X-Desk-Client':'mobile',if(csrf.isNotEmpty)'X-CSRF-Token':csrf});if(body!=null)req.body=jsonEncode(body);
  final response=await http.Response.fromStream(await client.send(req).timeout(const Duration(seconds:10))).timeout(const Duration(seconds:10));final data=jsonDecode(response.body);if(response.statusCode>=400){if(response.statusCode==401&&path!='/auth/login'){sessionToken=null;generation++;await storage.delete(key:'session');if(mounted)setState(()=>state=null);}throw Exception(data['error']??'Server request failed');}return data;
 }
 Future<void> connect()async{if(mutating||refreshing)return;try{final base=validateBase(server.text);if(username.text.trim().isEmpty||password.text.isEmpty)throw Exception('Enter your project username and password.');connectedBase=base;sessionToken=null;generation++;if(mounted)setState(()=>state=null);final session=await api('/auth/login',method:'POST',body:{'username':username.text.trim(),'password':password.text,'remember':true});sessionToken=session['token'] as String;csrf=session['csrf'] as String;buddies=[];buddiesCheckedAt=null;password.clear();await storage.write(key:'server',value:base);await storage.write(key:'session',value:sessionToken);await storage.write(key:'username',value:session['username'] as String);await refresh(throwErrors:true);}catch(e){if(mounted)setState(()=>info=e.toString());}}
 Future<void> refresh({bool throwErrors=false})async{if(connectedBase==null||sessionToken==null||refreshing||mutating)return;refreshing=true;final current=generation;try{final result=await Future.wait([api('/state'),api('/statuses')]);if(!mounted||current!=generation)return;setState((){state=Map<String,dynamic>.from(result[0]);statuses=List<dynamic>.from(result[1]);info='Signed in · shared project';});await refreshBuddies();}catch(e){if(mounted)setState(()=>info='Disconnected: $e');if(throwErrors)rethrow;}finally{refreshing=false;}}
 Future<void> change(String path,{String method='POST',Map<String,dynamic>? body})async{if(mutating)return;mutating=true;try{await api(path,method:method,body:body??{});if(mounted)setState(()=>info='Saved.');}catch(e){if(mounted)setState(()=>info=e.toString());}finally{mutating=false;await refresh();}}
 Future<void> forget()async{if(sessionToken!=null){try{await api('/auth/logout',method:'POST',body:{});}catch(e){if(sessionToken!=null){if(mounted)setState(()=>info='Could not sign out. Check your connection and retry.');return;}}}generation++;sessionToken=null;csrf='';buddies=[];buddiesCheckedAt=null;await storage.delete(key:'session');if(!mounted)return;setState((){state=null;statuses=[];password.clear();info='Signed out on this device.';});}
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
 Future<void> recoverBuddy(dynamic buddy)async{final current=generation;final accepted=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Allow re-pairing?'),content:const Text('For five minutes this buddy may request a replacement credential. Hold its BOOT button for two seconds, then compare and approve the new code on the website. Its identity stays the same.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Allow re-pairing'))]));if(accepted!=true||!mounted||current!=generation)return;buddiesCheckedAt=null;await change('/devices/${Uri.encodeComponent(buddy['id'] as String)}/recovery');}
 Future<void> scan()async{final result=await Navigator.of(context).push<String>(MaterialPageRoute(builder:(_)=>const ScanPage()));if(result==null||!mounted)return;try{final base=validateBase(result);final accepted=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Use this server?'),content:Text(base),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Use address'))]));if(accepted==true)server.text=base;}catch(e){setState(()=>info=e.toString());}}
 @override void didChangeAppLifecycleState(AppLifecycleState s){active=s==AppLifecycleState.resumed;if(active)refresh();}
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);timer?.cancel();client.close();for(final c in [server,username,password,message,label,color]){c.dispose();}super.dispose();}
 @override Widget build(BuildContext context){final s=state,st=s?['status'];final remaining=(s?['remaining'] as num?)?.toInt()??1500;final time='${(remaining~/60).toString().padLeft(2,'0')}:${(remaining%60).toString().padLeft(2,'0')}';final statusColor=st==null?const Color(0xFFB7F66B):Color(int.parse((st['color'] as String).replaceFirst('#','FF'),radix:16));
 return Scaffold(appBar:AppBar(title:const Text('Desk Buddy')),body:SafeArea(child:ListView(padding:const EdgeInsets.all(20),children:[
  Text(info,semanticsLabel:info),const SizedBox(height:16),
  ExpansionTile(title:const Text('Project sign-in'),initiallyExpanded:s==null,children:[TextField(controller:server,decoration:const InputDecoration(labelText:'HTTPS server URL'),keyboardType:TextInputType.url,autocorrect:false),TextField(controller:username,autofillHints:const [AutofillHints.username],autocorrect:false,decoration:const InputDecoration(labelText:'Username')),TextField(controller:password,obscureText:true,autofillHints:const [AutofillHints.password],autocorrect:false,enableSuggestions:false,decoration:const InputDecoration(labelText:'Password'),onSubmitted:(_)=>connect()),Wrap(spacing:8,children:[FilledButton(onPressed:connect,child:const Text('Sign in')),OutlinedButton(onPressed:scan,child:const Text('Scan QR')),TextButton(onPressed:forget,child:const Text('Sign out'))]),const Text('Use your team’s shared project login. The app remembers your session, not your password. QR fills the server address only.')]),
  if(s!=null)...[
   Card(child:Padding(padding:const EdgeInsets.all(24),child:Column(children:[Text(st['label'],style:TextStyle(fontSize:30,color:statusColor,fontWeight:FontWeight.bold)),const SizedBox(height:20),Text(time,style:const TextStyle(fontSize:48)),Text(s['timerState']),const SizedBox(height:16),Text(s['message'],textAlign:TextAlign.center),const SizedBox(height:12),Text(s['device']['connected']?'ESP32 connected':'No cloud-connected ESP32 detected')]))),
   Wrap(spacing:8,children:statuses.map((item)=>ChoiceChip(label:Text(item['label']),selected:item['id']==st['id'],onSelected:(_)=>change('/state/status',method:'PUT',body:{'statusId':item['id']}))).toList()),
   const SizedBox(height:20),TextField(controller:message,maxLength:40,decoration:InputDecoration(labelText:'New message',hintText:s['message'])),FilledButton(onPressed:()=>change('/state/message',method:'PUT',body:{'message':message.text}),child:const Text('Send message')),
   const SizedBox(height:16),DropdownButton<int>(value:seconds,isExpanded:true,items:const [DropdownMenuItem(value:10,child:Text('10 seconds · test')),DropdownMenuItem(value:1500,child:Text('25 minutes · focus')),DropdownMenuItem(value:300,child:Text('5 minutes · break')),DropdownMenuItem(value:3000,child:Text('50 minutes · deep work'))],onChanged:(v)=>setState(()=>seconds=v!)),
   Wrap(spacing:8,children:[FilledButton(onPressed:()=>change('/timer/start',body:{'seconds':seconds}),child:const Text('Start')),OutlinedButton(onPressed:['running','paused'].contains(s['timerState'])?()=>change('/timer/${s['timerState']=='paused'?'resume':'pause'}'):null,child:Text(s['timerState']=='paused'?'Resume':'Pause')),TextButton(onPressed:()=>change('/timer/stop'),child:const Text('Stop / reset'))]),
   const SizedBox(height:20),ExpansionTile(title:const Text('Manage statuses'),children:[TextField(controller:label,maxLength:16,decoration:const InputDecoration(labelText:'Status name')),TextField(controller:color,decoration:const InputDecoration(labelText:'Color (#RRGGBB)')),FilledButton(onPressed:()=>change('/statuses',body:{'label':label.text,'color':color.text}),child:const Text('Add status')),for(final item in statuses.where((x)=>x['builtIn']==false))ListTile(title:Text(item['label']),trailing:IconButton(tooltip:'Delete ${item['label']}',icon:const Icon(Icons.delete_outline),onPressed:()=>change('/statuses/${item['id']}',method:'DELETE')))]),
   const SizedBox(height:20),ExpansionTile(title:const Text('Desk Buddies'),children:[
    const Text('Buddy ID shows the last eight characters of the permanent device UUID.'),
    TextButton(onPressed:()=>refreshBuddies(force:true),child:const Text('Refresh devices')),
    if(buddyInfo.isNotEmpty)Text(buddyInfo),
    if(buddyInfo.isEmpty&&buddies.isEmpty)const Text('No paired Desk Buddies yet.'),
    for(final buddy in buddies)BuddyTile(buddy:Map<String,dynamic>.from(buddy as Map),onRename:mutating?null:()=>renameBuddy(buddy),onRemove:mutating?null:()=>removeBuddy(buddy),onRecover:mutating?null:()=>recoverBuddy(buddy))
   ]),
   const SizedBox(height:20),Text('Teams: ${s['teams']['connected']?'connected':'not connected'} · ${s['teams']['activity']??'no presence received'}'),if(s['teams']['error']!=null)Text(s['teams']['error']),const Text('Connect your Microsoft account in the website first. This app can then enable or pause presence sync.'),
   if(s['teams']['connected']==true)Wrap(spacing:8,children:[OutlinedButton(onPressed:()=>change('/teams/mode',method:'PUT',body:{'enabled':!(s['teams']['enabled']==true&&s['source']=='teams')}),child:Text(s['teams']['enabled']==true&&s['source']=='teams'?'Pause Teams sync':'Use Teams status')),TextButton(onPressed:()=>change('/teams/disconnect'),child:const Text('Disconnect Teams'))]),
  ]
 ])));
 }
}
class ScanPage extends StatefulWidget {const ScanPage({super.key});@override State<ScanPage> createState()=>_ScanState();}
class _ScanState extends State<ScanPage>{final controller=MobileScannerController();bool done=false;@override void dispose(){controller.dispose();super.dispose();}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Scan server QR')),body:MobileScanner(controller:controller,onDetect:(capture){if(done)return;for(final code in capture.barcodes){final value=code.rawValue;if(value!=null){done=true;Navigator.pop(context,value);break;}}}));}
