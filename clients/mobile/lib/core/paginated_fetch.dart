import 'api_client.dart';
import 'result.dart';

Future<Result<List<T>>> paginatedFetch<T>(
  ApiClient client,
  String path,
  String itemsKey,
  T Function(Map<String, dynamic>) fromJson,
) async {
  final all = <T>[];
  String? pageToken;

  do {
    final params = <String, String>{'page_size': '200'};
    if (pageToken != null) params['page_token'] = pageToken;

    final result = await client.get(path, queryParams: params);
    if (result.error != null) return (data: null, error: result.error);

    final body = result.data!;
    all.addAll(
      (body[itemsKey] as List).map((e) => fromJson(e as Map<String, dynamic>)),
    );
    pageToken = nextPageToken(body);
  } while (pageToken != null);

  return (data: all, error: null);
}

/// The response's next page token; null on the last page, which the server
/// marks with an empty token (AIP-158).
String? nextPageToken(Map<String, dynamic> body) {
  final token = body['next_page_token'] as String?;
  return token == null || token.isEmpty ? null : token;
}
