import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

void main() { WidgetsFlutterBinding.ensureInitialized(); runApp(const DeskApp()); }
class DeskApp extends StatelessWidget {
 const DeskApp({super.key});
 @override Widget build(BuildContext context) => MaterialApp(title:'Smart Desk',debugShowCheckedModeBanner:false,builder:(context,child)=>MaterialUiCompatibilityBridge(child:child!),theme:ThemeData(brightness:Brightness.dark,colorSchemeSeed:const Color(0xFFB7F66B),useMaterial3:true),home:const ControllerPage());
}
class ControllerPage extends StatefulWidget {
 const ControllerPage({super.key});
 @override State<ControllerPage> createState()=>_ControllerState();
}
class _ControllerState extends State<ControllerPage> with WidgetsBindingObserver {
 final server=TextEditingController(),key=TextEditingController(),message=TextEditingController(),label=TextEditingController(),color=TextEditingController(text:'#F59E0B');
 final storage=const FlutterSecureStorage();final client=http.Client();
 Map<String,dynamic>? state;List<dynamic> statuses=[];Timer? timer;bool refreshing=false,mutating=false,active=true;String? connectedBase,connectedKey;String info='Connect to your project server.';int seconds=1500;
 @override void initState(){super.initState();WidgetsBinding.instance.addObserver(this);restore();timer=Timer.periodic(const Duration(seconds:2),(_){if(active)refresh();});}
 Future<void> restore()async{final base=await storage.read(key:'server'),secret=await storage.read(key:'key');if(!mounted)return;server.text=base??'';key.text=secret??'';if(server.text.isNotEmpty&&key.text.isNotEmpty)await connect();}
 String validateBase(String raw){final u=Uri.tryParse(raw.trim());if(u==null||u.host.isEmpty||u.userInfo.isNotEmpty||u.hasQuery||u.hasFragment||!['','/'].contains(u.path)||!(u.scheme=='https'||(kDebugMode&&u.scheme=='http')))throw Exception('Use an HTTPS server origin. HTTP is available only in debug builds.');return u.origin;}
 Future<dynamic> api(String path,{String method='GET',Map<String,dynamic>? body})async{
  if(connectedBase==null)throw Exception('Connect first.');
  final req=http.Request(method,Uri.parse('$connectedBase/api$path'));req.headers.addAll({'Authorization':'Bearer $connectedKey','Content-Type':'application/json'});if(body!=null)req.body=jsonEncode(body);
  final response=await http.Response.fromStream(await client.send(req).timeout(const Duration(seconds:10))).timeout(const Duration(seconds:10));final data=jsonDecode(response.body);if(response.statusCode>=400)throw Exception(data['error']??'Server request failed');return data;
 }
 Future<void> connect()async{if(mutating||refreshing)return;try{final base=validateBase(server.text);if(key.text.trim().isEmpty)throw Exception('Enter your project access key.');connectedBase=base;connectedKey=key.text.trim();await refresh(throwErrors:true);await storage.write(key:'server',value:base);await storage.write(key:'key',value:connectedKey);}catch(e){connectedBase=null;connectedKey=null;if(mounted)setState(()=>info=e.toString());}}
 Future<void> refresh({bool throwErrors=false})async{if(connectedBase==null||refreshing||mutating)return;refreshing=true;try{final result=await Future.wait([api('/state'),api('/statuses')]);if(!mounted)return;setState((){state=Map<String,dynamic>.from(result[0]);statuses=List<dynamic>.from(result[1]);info='Connected · shared server';});}catch(e){if(mounted)setState(()=>info='Disconnected: $e');if(throwErrors)rethrow;}finally{refreshing=false;}}
 Future<void> change(String path,{String method='POST',Map<String,dynamic>? body})async{if(mutating)return;mutating=true;try{await api(path,method:method,body:body??{});if(mounted)setState(()=>info='Saved.');}catch(e){if(mounted)setState(()=>info=e.toString());}finally{mutating=false;await refresh();}}
 Future<void> forget()async{connectedBase=null;connectedKey=null;await storage.delete(key:'server');await storage.delete(key:'key');if(!mounted)return;setState((){state=null;statuses=[];key.clear();info='Disconnected. Saved key removed.';});}
 Future<void> scan()async{final result=await Navigator.of(context).push<String>(MaterialPageRoute(builder:(_)=>const ScanPage()));if(result==null||!mounted)return;try{final base=validateBase(result);final accepted=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Use this server?'),content:Text(base),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Use address'))]));if(accepted==true)server.text=base;}catch(e){setState(()=>info=e.toString());}}
 @override void didChangeAppLifecycleState(AppLifecycleState s){active=s==AppLifecycleState.resumed;if(active)refresh();}
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);timer?.cancel();client.close();for(final c in [server,key,message,label,color]){c.dispose();}super.dispose();}
 @override Widget build(BuildContext context){final s=state,st=s?['status'];final remaining=(s?['remaining'] as num?)?.toInt()??1500;final time='${(remaining~/60).toString().padLeft(2,'0')}:${(remaining%60).toString().padLeft(2,'0')}';final statusColor=st==null?const Color(0xFFB7F66B):Color(int.parse((st['color'] as String).replaceFirst('#','FF'),radix:16));
 return Scaffold(appBar:AppBar(title:const Text('Smart Desk')),body:SafeArea(child:ListView(padding:const EdgeInsets.all(20),children:[
  Text(info,semanticsLabel:info),const SizedBox(height:16),
  ExpansionTile(title:const Text('Server connection'),initiallyExpanded:s==null,children:[TextField(controller:server,decoration:const InputDecoration(labelText:'HTTPS server URL'),keyboardType:TextInputType.url,autocorrect:false),TextField(controller:key,obscureText:true,autocorrect:false,enableSuggestions:false,decoration:const InputDecoration(labelText:'Project access key')),Wrap(spacing:8,children:[FilledButton(onPressed:connect,child:const Text('Connect')),OutlinedButton(onPressed:scan,child:const Text('Scan QR')),TextButton(onPressed:forget,child:const Text('Forget key'))]),const Text('QR fills the address only. Enter the project key separately.')]),
  if(s!=null)...[
   Card(child:Padding(padding:const EdgeInsets.all(24),child:Column(children:[Text(st['label'],style:TextStyle(fontSize:30,color:statusColor,fontWeight:FontWeight.bold)),const SizedBox(height:20),Text(time,style:const TextStyle(fontSize:48)),Text(s['timerState']),const SizedBox(height:16),Text(s['message'],textAlign:TextAlign.center),const SizedBox(height:12),Text(s['device']['connected']?'ESP32 connected':'No cloud-connected ESP32 detected')]))),
   Wrap(spacing:8,children:statuses.map((item)=>ChoiceChip(label:Text(item['label']),selected:item['id']==st['id'],onSelected:(_)=>change('/state/status',method:'PUT',body:{'statusId':item['id']}))).toList()),
   const SizedBox(height:20),TextField(controller:message,maxLength:40,decoration:InputDecoration(labelText:'New message',hintText:s['message'])),FilledButton(onPressed:()=>change('/state/message',method:'PUT',body:{'message':message.text}),child:const Text('Send message')),
   const SizedBox(height:16),DropdownButton<int>(value:seconds,isExpanded:true,items:const [DropdownMenuItem(value:10,child:Text('10 seconds · test')),DropdownMenuItem(value:1500,child:Text('25 minutes · focus')),DropdownMenuItem(value:300,child:Text('5 minutes · break')),DropdownMenuItem(value:3000,child:Text('50 minutes · deep work'))],onChanged:(v)=>setState(()=>seconds=v!)),
   Wrap(spacing:8,children:[FilledButton(onPressed:()=>change('/timer/start',body:{'seconds':seconds}),child:const Text('Start')),OutlinedButton(onPressed:['running','paused'].contains(s['timerState'])?()=>change('/timer/${s['timerState']=='paused'?'resume':'pause'}'):null,child:Text(s['timerState']=='paused'?'Resume':'Pause')),TextButton(onPressed:()=>change('/timer/stop'),child:const Text('Stop / reset'))]),
   const SizedBox(height:20),ExpansionTile(title:const Text('Manage statuses'),children:[TextField(controller:label,maxLength:16,decoration:const InputDecoration(labelText:'Status name')),TextField(controller:color,decoration:const InputDecoration(labelText:'Color (#RRGGBB)')),FilledButton(onPressed:()=>change('/statuses',body:{'label':label.text,'color':color.text}),child:const Text('Add status')),for(final item in statuses.where((x)=>x['builtIn']==false))ListTile(title:Text(item['label']),trailing:IconButton(tooltip:'Delete ${item['label']}',icon:const Icon(Icons.delete_outline),onPressed:()=>change('/statuses/${item['id']}',method:'DELETE')))]),
   const SizedBox(height:20),Text('Teams: ${s['teams']['connected']?'connected':'not connected'} · ${s['teams']['activity']??'no presence received'}'),if(s['teams']['error']!=null)Text(s['teams']['error']),const Text('Connect your Microsoft account in the website first. This app can then enable or pause presence sync.'),
   if(s['teams']['connected']==true)Wrap(spacing:8,children:[OutlinedButton(onPressed:()=>change('/teams/mode',method:'PUT',body:{'enabled':!(s['teams']['enabled']==true&&s['source']=='teams')}),child:Text(s['teams']['enabled']==true&&s['source']=='teams'?'Pause Teams sync':'Use Teams status')),TextButton(onPressed:()=>change('/teams/disconnect'),child:const Text('Disconnect Teams'))]),
  ]
 ])));
 }
}
class ScanPage extends StatefulWidget {const ScanPage({super.key});@override State<ScanPage> createState()=>_ScanState();}
class _ScanState extends State<ScanPage>{final controller=MobileScannerController();bool done=false;@override void dispose(){controller.dispose();super.dispose();}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Scan server QR')),body:MobileScanner(controller:controller,onDetect:(capture){if(done)return;for(final code in capture.barcodes){final value=code.rawValue;if(value!=null){done=true;Navigator.pop(context,value);break;}}}));}
