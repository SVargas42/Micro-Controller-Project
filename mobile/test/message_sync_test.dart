import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:smart_desk_mobile/main.dart';

void main() {
  testWidgets('polling preserves an edited message and sending updates shared state', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'server': 'https://desk.example', 'session': 'test-session', 'username': 'teammate'});
    var sharedMessage = 'Ready when you are.';
    String? submitted;
    final client = MockClient((request) async {
      dynamic result;
      switch (request.url.path) {
        case '/api/auth/session': result = {'username': 'teammate', 'csrf': 'test-csrf'}; break;
        case '/api/statuses': result = [{'id': 'free', 'label': 'Free', 'color': '#34D399', 'builtIn': true}]; break;
        case '/api/devices': result = {'devices': []}; break;
        case '/api/state/message': submitted = jsonDecode(request.body)['message'] as String; sharedMessage = submitted!; result = {'ok': true}; break;
        case '/api/state': result = {'status': {'id': 'free', 'label': 'Free', 'color': '#34D399'}, 'remaining': 1500, 'timerState': 'idle', 'manualMessage': sharedMessage, 'message': sharedMessage, 'device': {'connected': true}}; break;
        default: throw StateError('Unexpected request ${request.url.path}');
      }
      return http.Response(jsonEncode(result), 200, headers: {'content-type': 'application/json'});
    });
    await tester.pumpWidget(MaterialApp(home: ControllerPage(httpClient: client)));
    for (var i = 0; i < 8; i++) { await tester.pump(const Duration(milliseconds: 100)); }
    final field = find.widgetWithText(TextField, 'Leave a message');
    expect(find.text('My Desk Buddies'), findsOneWidget);
    await tester.scrollUntilVisible(field, 200, scrollable: find.byType(Scrollable).first);
    await tester.enterText(field, 'Working on our project');
    sharedMessage = 'Changed on another laptop';
    await tester.pump(const Duration(seconds: 2)); await tester.pump(const Duration(milliseconds: 100));
    expect(tester.widget<TextField>(field).controller!.text, 'Working on our project');
    await tester.ensureVisible(find.text('Send message'));
    await tester.tap(find.text('Send message'));
    for (var i = 0; i < 8; i++) { await tester.pump(const Duration(milliseconds: 100)); }
    expect(submitted, 'Working on our project');
    expect(sharedMessage, 'Working on our project');
    expect(tester.widget<TextField>(field).controller!.text, 'Working on our project');
    expect(find.text('Message saved'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
