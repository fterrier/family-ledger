import 'package:family_ledger_mobile/core/api_client.dart';
import 'package:family_ledger_mobile/core/api_error.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _aip193(int code, String status, String reason) => {
  'error': {
    'code': code,
    'status': status,
    'message': 'transactions/t1 was modified',
    'details': [
      {
        '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
        'reason': reason,
        'domain': 'family-ledger',
        'metadata': <String, dynamic>{},
      },
    ],
  },
};

void main() {
  group('ApiClient.errorFromBody (AIP-193)', () {
    test('a server error carries the ErrorInfo reason and message', () {
      final error = ApiClient.errorFromBody(
        409,
        _aip193(409, 'ABORTED', 'ETAG_MISMATCH'),
      );

      expect(error, isA<ServerError>());
      error as ServerError;
      expect(error.statusCode, 409);
      expect(error.code, 'ETAG_MISMATCH');
      expect(error.message, 'transactions/t1 was modified');
    });

    test('a 400 is a validation error with the message', () {
      final error = ApiClient.errorFromBody(
        400,
        _aip193(400, 'INVALID_ARGUMENT', 'INVALID_REQUEST'),
      );

      expect(error, isA<ValidationError>());
      expect(
        (error as ValidationError).message,
        'transactions/t1 was modified',
      );
    });

    test('a body that is not an API error still gives an error', () {
      final error = ApiClient.errorFromBody(502, {'unexpected': true});

      expect(error, isA<ServerError>());
      expect((error as ServerError).message, 'Unknown error');
    });
  });
}
