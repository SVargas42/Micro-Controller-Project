import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

typedef DeskWrite = Future<bool> Function(String path,
    {String method, Map<String, dynamic>? body});

Color deskColor(String value) => RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(value)
    ? Color(int.parse(value.substring(1), radix: 16) | 0xff000000)
    : const Color(0xffb7f66b);

class DeskPreview extends StatefulWidget {
  const DeskPreview({super.key, required this.state});
  final Map<String, dynamic> state;
  @override
  State<DeskPreview> createState() => _DeskPreviewState();
}

class _DeskPreviewState extends State<DeskPreview>
    with SingleTickerProviderStateMixin {
  late final AnimationController colors;
  Timer? ticker;
  DateTime received = DateTime.now();
  @override
  void initState() {
    super.initState();
    colors = AnimationController(vsync: this, duration: const Duration(seconds: 48))..repeat();
    ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }
  @override
  void didUpdateWidget(covariant DeskPreview oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.state, widget.state)) received = DateTime.now();
  }
  @override
  void dispose() { ticker?.cancel(); colors.dispose(); super.dispose(); }
  String clock(int seconds) => '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}';
  String at(num time) => TimeOfDay.fromDateTime(DateTime.fromMillisecondsSinceEpoch(time.toInt())).format(context);
  @override
  Widget build(BuildContext context) {
    final s = widget.state, status = s['status'] as Map;
    final calendar = s['calendar'] as Map?;
    final event = calendar?['activeEvent'] as Map?;
    final plan = s['timerPlan'] as Map?;
    final elapsed = DateTime.now().difference(received).inSeconds;
    final remaining = ((s['remaining'] as num).toInt() - (s['timerState'] == 'running' ? elapsed : 0)).clamp(0, 86400);
    final reduced = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(animation: colors, builder: (context, _) {
      final accent = status['colorEffect'] == 'rainbow'
          ? (reduced ? const Color(0xffa78bfa) : HSLColor.fromAHSL(1, colors.value * 360, .70, .67).toColor())
          : deskColor(status['color'] as String);
      return Card(child: Padding(padding: const EdgeInsets.all(24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Text('DESK STATUS'), const SizedBox(height: 12),
        Text(status['label'] as String, style: TextStyle(fontSize: 30, color: accent, fontWeight: FontWeight.bold)),
        const SizedBox(height: 16),
        if (event != null) ...[
          Wrap(spacing: 12, runSpacing: 6, children: [const Text('ON YOUR CALENDAR'), Text('● ${event['calendarName']}')]),
          const SizedBox(height: 12), Text(event['title'] as String, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text('${at(event['startsAt'] as num)} – ${at(event['endsAt'] as num)} · ${((event['durationSec'] as num) / 60).round()} min'),
          const SizedBox(height: 12),
          Text('${((((event['endsAt'] as num) - (event['serverTime'] as num)) / 60000) - elapsed / 60).ceil().clamp(0, 10080)} min remaining', style: Theme.of(context).textTheme.titleLarge),
          Text('Available at ${at((event['busyUntil'] ?? event['endsAt']) as num)}'),
        ] else ...[
          Text(clock(remaining), style: const TextStyle(fontSize: 48)),
          Text(plan != null && ['running', 'paused'].contains(s['timerState'])
              ? '${plan['phase'] == 'break' ? 'Break' : 'Focus'} · round ${plan['round']} of ${plan['rounds']} · ${s['timerState']}'
              : '${s['timerState']}'),
          if ((s['timerLabel'] ?? '').toString().isNotEmpty) Text(s['timerLabel'] as String),
        ],
        const SizedBox(height: 16), Text((s['manualMessage'] ?? s['message'] ?? '') as String),
        const SizedBox(height: 16), Text(s['device']?['connected'] == true ? 'ESP32 connected' : 'No cloud-connected ESP32 detected', style: Theme.of(context).textTheme.bodySmall),
      ])));
    });
  }
}

class FocusControls extends StatefulWidget {
  const FocusControls({super.key, required this.write, required this.timerState});
  final DeskWrite write;
  final String timerState;
  @override
  State<FocusControls> createState() => _FocusControlsState();
}
class _FocusControlsState extends State<FocusControls> {
  final form = GlobalKey<FormState>();
  final task = TextEditingController(), focus = TextEditingController(text: '25'), rest = TextEditingController(text: '5'), rounds = TextEditingController(text: '4');
  bool pomodoro = false, saving = false;
  @override
  void dispose() { for (final c in [task, focus, rest, rounds]) { c.dispose(); } super.dispose(); }
  Widget number(TextEditingController controller, String label, int max) => TextFormField(controller: controller, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: label), validator: (v) {
    final n = int.tryParse(v ?? ''); return n == null || n < 1 || n > max ? 'Enter 1–$max' : null;
  });
  Future<void> start() async {
    if (!form.currentState!.validate()) return;
    setState(() => saving = true);
    try { await widget.write('/timer/${pomodoro ? 'pomodoro' : 'start'}', body: {
      'label': task.text.trim(),
      if (pomodoro) ...{'focusSeconds': int.parse(focus.text) * 60, 'breakSeconds': int.parse(rest.text) * 60, 'rounds': int.parse(rounds.text)}
      else 'seconds': int.parse(focus.text) * 60,
    }); } finally { if (mounted) setState(() => saving = false); }
  }
  @override
  Widget build(BuildContext context) => Form(key: form, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text('Make time for your next task', style: Theme.of(context).textTheme.titleLarge),
    const SizedBox(height: 12), Wrap(spacing: 8, children: [
      ChoiceChip(label: const Text('Focus timer'), selected: !pomodoro, onSelected: saving ? null : (_) => setState(() => pomodoro = false)),
      ChoiceChip(label: const Text('Pomodoro'), selected: pomodoro, onSelected: saving ? null : (_) => setState(() => pomodoro = true)),
    ]),
    TextFormField(controller: task, maxLength: 40, decoration: const InputDecoration(labelText: 'Task name', hintText: 'e.g. Review lecture notes')),
    number(focus, 'Focus · minutes', 120),
    if (pomodoro) ...[number(rest, 'Break · minutes', 60), number(rounds, 'Rounds', 12), const SizedBox(height: 8), const Text('Focus and break periods alternate automatically. Each round includes a break.')],
    const SizedBox(height: 16), Wrap(spacing: 8, runSpacing: 8, children: [
      FilledButton(onPressed: saving ? null : start, child: Text(pomodoro ? 'Start Pomodoro' : 'Start timer')),
      OutlinedButton(onPressed: saving || !['running', 'paused'].contains(widget.timerState) ? null : () => widget.write('/timer/${widget.timerState == 'paused' ? 'resume' : 'pause'}'), child: Text(widget.timerState == 'paused' ? 'Resume' : 'Pause')),
      TextButton(onPressed: saving ? null : () => widget.write('/timer/stop'), child: const Text('Stop / reset')),
    ]),
  ]));
}

class CalendarControls extends StatefulWidget {
  const CalendarControls({super.key, required this.calendar, required this.source, required this.write});
  final Map<String, dynamic> calendar;
  final String source;
  final DeskWrite write;
  @override
  State<CalendarControls> createState() => _CalendarControlsState();
}
class _CalendarControlsState extends State<CalendarControls> {
  final form = GlobalKey<FormState>();
  final name = TextEditingController(), url = TextEditingController();
  int? interval;
  bool adding = false;
  @override
  void dispose() { name.dispose(); url.dispose(); super.dispose(); }
  Future<void> add() async {
    if (!form.currentState!.validate()) return;
    setState(() => adding = true);
    try { final ok = await widget.write('/calendars', body: {'name': name.text.trim(), 'url': url.text.trim()});
      if (ok) { name.clear(); url.clear(); }
    } finally { if (mounted) setState(() => adding = false); }
  }
  @override
  Widget build(BuildContext context) {
    final c = widget.calendar, connected = c['configured'] == true;
    final list = c['calendars'] as List? ?? [];
    final following = c['enabled'] == true && widget.source == 'calendar';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Follow your schedule', style: Theme.of(context).textTheme.titleLarge),
      const SizedBox(height: 12), Row(children: [Icon(connected ? Icons.event_available : Icons.calendar_today_outlined, color: connected ? const Color(0xffb7f66b) : null), const SizedBox(width: 10), Expanded(child: Text(!connected ? 'No calendar connected' : following ? 'Following calendar' : 'Calendar saved · automation paused'))]),
      if (c['error'] != null) Text(c['error'] as String),
      for (final entry in list) ListTile(contentPadding: EdgeInsets.zero, title: Text(entry['name'] as String), subtitle: Text(entry['error']?.toString() ?? (entry['lastSyncAt'] == null ? 'Waiting for first refresh' : 'Updated ${DateTime.fromMillisecondsSinceEpoch((entry['lastSyncAt'] as num).toInt()).toLocal()}')), trailing: IconButton(tooltip: 'Remove ${entry['name']}', icon: const Icon(Icons.close), onPressed: () => widget.write('/calendars/${Uri.encodeComponent(entry['id'] as String)}', method: 'DELETE'))),
      const SizedBox(height: 12), Form(key: form, child: Column(children: [
        TextFormField(controller: name, maxLength: 40, decoration: const InputDecoration(labelText: 'Calendar name', hintText: 'e.g. Work or Classes'), validator: (v) => v == null || v.trim().isEmpty ? 'Enter a calendar name' : null),
        TextFormField(controller: url, obscureText: true, autocorrect: false, enableSuggestions: false, decoration: const InputDecoration(labelText: 'Published Outlook ICS link'), validator: (v) => Uri.tryParse(v?.trim() ?? '')?.scheme == 'https' ? null : 'Enter an HTTPS ICS link'),
      ])),
      const SizedBox(height: 16), Wrap(spacing: 8, runSpacing: 8, children: [
        FilledButton(onPressed: adding || list.length >= 5 ? null : add, child: const Text('Add calendar')),
        OutlinedButton(onPressed: !connected ? null : () => widget.write('/calendar/mode', method: 'PUT', body: {'enabled': !following}), child: Text(following ? 'Pause calendar sync' : 'Use calendar status')),
        TextButton(onPressed: !connected ? null : () => widget.write('/calendar/refresh'), child: const Text('Refresh now')),
        TextButton(onPressed: !connected ? null : () => widget.write('/calendar', method: 'DELETE'), child: const Text('Disconnect all')),
      ]),
      ExpansionTile(tilePadding: EdgeInsets.zero, title: const Text('Refresh options'), children: [
        DropdownButtonFormField<int>(initialValue: interval ?? (c['refreshMinutes'] as num?)?.toInt() ?? 5, decoration: const InputDecoration(labelText: 'Refresh interval'), items: [1, 2, 5, 10, 15].map((n) => DropdownMenuItem(value: n, child: Text(n == 1 ? 'Every minute' : 'Every $n minutes'))).toList(), onChanged: (v) => interval = v),
        TextButton(onPressed: () => widget.write('/calendar/settings', method: 'PUT', body: {'refreshMinutes': interval ?? c['refreshMinutes'] ?? 5}), child: const Text('Save interval')),
        const Text('Applies to all calendars. Outlook may take longer to publish changes.'),
      ]),
      const ExpansionTile(tilePadding: EdgeInsets.zero, title: Text('How to connect your Outlook calendar'), children: [Padding(padding: EdgeInsets.only(bottom: 16), child: Text('1. Open Outlook on the web. Select Settings → Calendar → Shared calendars.\n\n2. Under Publish a calendar, choose a calendar and permissions that include event titles.\n\n3. Select Publish and copy the ICS link.\n\n4. Paste it above, add the calendar, then select Use calendar status.\n\nKeep the link private. Event titles appear on your desk. Connect up to five Outlook calendars. If publishing is unavailable, contact your administrator.'))]),
    ]);
  }
}

class StatusComposer extends StatefulWidget {
  const StatusComposer({super.key, required this.write, required this.statuses});
  final DeskWrite write;
  final List<dynamic> statuses;
  @override
  State<StatusComposer> createState() => _StatusComposerState();
}
class _StatusComposerState extends State<StatusComposer> {
  final name = TextEditingController(), hex = TextEditingController(text: '#F59E0B');
  final palette = ['#F59E0B', '#38BDF8', '#A78BFA', '#34D399', '#FB7185', '#94A3B8'];
  bool rgb = false;
  final storage = const FlutterSecureStorage();
  @override
  void initState() { super.initState(); loadPalette(); }
  Future<void> loadPalette() async {
    try {
      final saved = await storage.read(key: 'status-palette');
      final values = saved?.split(',');
      if (mounted && values != null && values.length == 6 && values.every((c) => RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(c))) {
        setState(() { palette.setAll(0, values); });
      }
    } catch (_) { /* Color preferences are optional; keep the defaults. */ }
  }
  Future<void> editPalette() async {
    final editor = TextEditingController(text: palette.first);
    var slot = 0;
    final result = await showDialog<String>(context: context, builder: (dialogContext) => StatefulBuilder(builder: (context, update) => AlertDialog(
      title: const Text('Edit suggested color'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        DropdownButton<int>(value: slot, isExpanded: true, items: List.generate(6, (i) => DropdownMenuItem(value: i, child: Text('Preset ${i + 1} · ${palette[i]}'))), onChanged: (value) => update(() { slot = value!; editor.text = palette[slot]; })),
        TextField(controller: editor, decoration: const InputDecoration(labelText: 'Color (#RRGGBB)')),
      ]), actions: [TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel')), FilledButton(onPressed: () {
        if (RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(editor.text.trim())) Navigator.pop(dialogContext, editor.text.trim().toUpperCase());
        else ScaffoldMessenger.of(dialogContext).showSnackBar(const SnackBar(content: Text('Enter a valid color such as #38BDF8.')));
      }, child: const Text('Apply'))],
    )));
    editor.dispose();
    if (result == null || !mounted) return;
    setState(() => palette[slot] = result);
    try { await storage.write(key: 'status-palette', value: palette.join(',')); }
    catch (_) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Color updated for this session; preferences could not be saved.'))); }
  }
  @override
  void dispose() { name.dispose(); hex.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => ExpansionTile(tilePadding: EdgeInsets.zero, title: const Text('Manage custom statuses'), children: [
    TextField(controller: name, maxLength: 16, decoration: const InputDecoration(labelText: 'Status name', hintText: 'Custom status'), style: TextStyle(color: deskColor(hex.text))),
    Row(children: [
      Tooltip(message: 'Solid color', child: ChoiceChip(label: const Text('Solid'), avatar: CircleAvatar(backgroundColor: deskColor(hex.text)), selected: !rgb, onSelected: (_) => setState(() => rgb = false))),
      const SizedBox(width: 12), Tooltip(message: 'RGB', child: ChoiceChip(label: const Text('RGB'), avatar: Container(width: 20, height: 20, decoration: const BoxDecoration(shape: BoxShape.circle, gradient: SweepGradient(colors: [Colors.red, Colors.yellow, Colors.green, Colors.blue, Colors.purple, Colors.red]))), selected: rgb, onSelected: (_) => setState(() => rgb = true))),
    ]),
    const SizedBox(height: 12), Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [const Text('Suggested colors'), TextButton(onPressed: editPalette, child: const Text('Edit palette'))]),
    Wrap(spacing: 8, children: [for (final value in palette) IconButton(tooltip: value, onPressed: () => setState(() { hex.text = value; rgb = false; }), icon: Icon(Icons.circle, color: deskColor(value)))]),
    TextField(controller: hex, decoration: const InputDecoration(labelText: 'Solid color (#RRGGBB)'), onChanged: (_) => setState(() {})),
    FilledButton(onPressed: () async {
      if (name.text.trim().isEmpty || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex.text)) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a status name and a valid color such as #F59E0B.'))); return;
      }
      if (await widget.write('/statuses', body: {'label': name.text.trim(), 'color': hex.text, 'colorEffect': rgb ? 'rainbow' : 'solid'})) name.clear();
    }, child: const Text('Add status')),
    for (final item in widget.statuses.where((s) => s['builtIn'] == false)) ListTile(title: Text(item['label'] as String), subtitle: Text(item['colorEffect'] == 'rainbow' ? 'RGB' : 'Solid'), trailing: Wrap(children: [
      IconButton(tooltip: 'Change color style for ${item['label']}', icon: const Icon(Icons.palette_outlined), onPressed: () => widget.write('/statuses/${Uri.encodeComponent(item['id'] as String)}', method: 'PATCH', body: {'colorEffect': item['colorEffect'] == 'rainbow' ? 'solid' : 'rainbow'})),
      IconButton(tooltip: 'Delete ${item['label']}', icon: const Icon(Icons.delete_outline), onPressed: () => widget.write('/statuses/${Uri.encodeComponent(item['id'] as String)}', method: 'DELETE')),
    ])),
  ]);
}
