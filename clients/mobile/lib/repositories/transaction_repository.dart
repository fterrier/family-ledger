import '../core/api_client.dart';
import '../core/paginated_fetch.dart';
import '../core/api_error.dart';
import '../core/result.dart';
import '../models/doctor_issue.dart';
import '../models/transaction.dart';
import '../screens/transactions/transaction_filter.dart';

/// A preview imbalance derived from a validate_only PATCH's accountless filler
/// posting(s) — one per still-unbalanced symbol. [amount] is already the
/// value that would need to be added to balance that symbol (the filler
/// posting's own units.amount, not the raw unbalanced sum) — passed
/// through as the server's own string, never parsed to a double.
typedef Imbalance = ({String symbol, String amount});

class TransactionRepository {
  final ApiClient _client;

  TransactionRepository(this._client);

  Future<Result<Map<String, dynamic>>> createTransaction(TransactionCreate tx) {
    return _client.post('/transactions', tx.toJson());
  }

  Future<Result<TransactionResource>> getTransaction(
    String name, {
    String? convert,
  }) async {
    final result = await _client.get(
      '/$name',
      queryParams: convert != null ? {'convert': convert} : null,
    );
    if (result.error != null) return (data: null, error: result.error);
    return (data: TransactionResource.fromJson(result.data!), error: null);
  }

  Future<Result<TransactionResource>> updateTransaction(
    String name,
    TransactionUpdate tx,
  ) async {
    final result = await _patch(name, tx.toJson());
    if (result.error != null) return (data: null, error: result.error);
    return (data: TransactionResource.fromJson(result.data!), error: null);
  }

  /// PATCH the edit's fields (the mask), or with [validateOnly] get what it
  /// would store without storing it (AIP-163).
  Future<Result<Map<String, dynamic>>> _patch(
    String name,
    Map<String, dynamic> body, {
    bool validateOnly = false,
  }) => _client.patch(
    '/$name',
    body,
    queryParams: {
      'update_mask': TransactionUpdate.updateMask,
      if (validateOnly) 'validate_only': 'true',
    },
  );

  // One nonconforming issue (e.g. a future issue type/version skew) must
  // not blank every red indicator app-wide — skip just that entry.
  List<DoctorIssue> _parseIssues(Object? issuesJson) {
    final issues = <DoctorIssue>[];
    for (final entry in (issuesJson as List).cast<Map<String, dynamic>>()) {
      try {
        issues.add(DoctorIssue.fromJson(entry));
      } catch (_) {
        continue;
      }
    }
    return issues;
  }

  Future<Result<List<DoctorIssue>>> runDoctorIssues() async {
    final result = await _client.post('/ledger:doctor', {});
    if (result.error != null) return (data: null, error: result.error);
    return (data: _parseIssues(result.data!['issues']), error: null);
  }

  /// Previews imbalances for a not-yet-saved edit of [name], without
  /// persisting anything: a validate_only PATCH (AIP-163) returns exactly
  /// what the server would store, including an accountless filler posting
  /// per still-unbalanced symbol (see ADR 0012) — this just picks those out.
  /// The server computes balance via each posting's weight
  /// (cost/price-adjusted, not raw units) — the client never re-derives that
  /// rule itself.
  Future<Result<List<Imbalance>>> previewUpdate(
    String name,
    TransactionUpdate tx,
  ) async {
    // Without the etag: the hint should stay current if the transaction
    // changed elsewhere; the save still sends it and gets the 409.
    final result = await _patch(
      name,
      tx.toJson()..remove('etag'),
      validateOnly: true,
    );
    if (result.error != null) return (data: null, error: result.error);
    final postings = result.data!['postings'] as List;
    final imbalances = <Imbalance>[];
    // One malformed posting (e.g. a future field/version skew) must not
    // blank the whole preview — skip just that entry, same as _parseIssues.
    for (final entry in postings.cast<Map<String, dynamic>>()) {
      try {
        final posting = PostingResource.fromJson(entry);
        if (posting.account != null) continue;
        imbalances.add((
          symbol: posting.units.symbol,
          amount: posting.units.amount,
        ));
      } catch (_) {
        continue;
      }
    }
    return (data: imbalances, error: null);
  }

  /// [convert] asks the server to value each foreign-currency posting's
  /// weight in that currency at the transaction date (`converted_weights`)
  /// — the app's default display currency, not a user filter.
  Future<Result<(List<TransactionResource>, String?)>> listTransactions({
    int pageSize = 100,
    String? pageToken,
    TransactionFilter? filter,
    String? convert,
  }) async {
    final params = <String, String>{
      'page_size': '$pageSize',
      'order_by': 'transaction_date desc',
    };
    if (pageToken != null) params['page_token'] = pageToken;
    if (filter != null) params.addAll(filter.toQueryParams());
    if (convert != null) params['convert'] = convert;

    final result = await _client.get('/transactions', queryParams: params);
    if (result.error != null) return (data: null, error: result.error);

    final body = result.data!;
    final transactions = (body['transactions'] as List)
        .map((e) => TransactionResource.fromJson(e as Map<String, dynamic>))
        .toList();
    return (data: (transactions, nextPageToken(body)), error: null);
  }

  Future<ApiError?> deleteTransaction(String name) => _client.delete('/$name');

  Future<Result<TransactionResource>> mergeTransactions(
    String primary,
    String secondary,
  ) async {
    final result = await _client.post('/transactions:merge', {
      'primary_transaction': primary,
      'secondary_transaction': secondary,
    });
    if (result.error != null) return (data: null, error: result.error);
    return (data: TransactionResource.fromJson(result.data!), error: null);
  }

  Future<Result<(int, int)>> getYearRange() async {
    final results = await Future.wait([
      _client.get(
        '/transactions',
        queryParams: {'page_size': '1', 'order_by': 'transaction_date'},
      ),
      _client.get(
        '/transactions',
        queryParams: {'page_size': '1', 'order_by': 'transaction_date desc'},
      ),
    ]);
    for (final r in results) {
      if (r.error != null) return (data: null, error: r.error);
    }
    final oldest = results[0].data!['transactions'] as List;
    final newest = results[1].data!['transactions'] as List;
    final now = DateTime.now().year;
    if (oldest.isEmpty) return (data: (now, now), error: null);
    final oldestYear = DateTime.parse(
      (oldest.first as Map)['transaction_date'] as String,
    ).year;
    final newestYear = newest.isEmpty
        ? now
        : DateTime.parse(
            (newest.first as Map)['transaction_date'] as String,
          ).year;
    return (data: (oldestYear, newestYear), error: null);
  }
}
