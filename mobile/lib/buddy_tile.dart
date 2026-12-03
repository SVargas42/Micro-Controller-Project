import 'package:material_ui/material_ui.dart';

String buddyUuidSuffix(Map<String, dynamic> buddy) {
  final uuid = buddy['device_uuid'] as String?;
  return uuid != null && uuid.length >= 8
      ? uuid.substring(uuid.length - 8)
      : 'Unavailable';
}

class BuddyTile extends StatelessWidget {
  const BuddyTile({super.key, required this.buddy, this.onRename, this.onRemove, this.onRecover});

  final Map<String, dynamic> buddy;
  final VoidCallback? onRename;
  final VoidCallback? onRemove;
  final VoidCallback? onRecover;

  @override
  Widget build(BuildContext context) {
    final removed = buddy['revoked_at'] != null;
    final expired = (buddy['expires_at'] as num).toInt() <=
        DateTime.now().millisecondsSinceEpoch;
    final status = removed
        ? 'Removed · access revoked'
        : expired
            ? 'Credential expired'
            : buddy['online'] == true
                ? 'Online'
                : 'Offline';
    final seen = buddy['last_seen'] as num?;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(buddy['name'] as String,
              style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 6),
          Text('Buddy ID · ${buddyUuidSuffix(buddy)}'),
          Text(status),
          Text(seen == null
              ? 'Not seen yet'
              : 'Last seen ${DateTime.fromMillisecondsSinceEpoch(seen.toInt()).toLocal()}'),
          TextButton.icon(
              onPressed: onRecover,
              icon: const Icon(Icons.refresh),
              label: const Text('Allow re-pairing')),
          if (!removed)
            Wrap(
              spacing: 8,
              children: [
                TextButton.icon(
                    onPressed: onRename,
                    icon: const Icon(Icons.edit_outlined),
                    label: const Text('Rename buddy')),
                TextButton.icon(
                    onPressed: onRemove,
                    icon: const Icon(Icons.link_off),
                    label: const Text('Remove buddy')),
              ],
            ),
        ],
      ),
    );
  }
}
