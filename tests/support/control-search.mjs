import { CONTROL_QUERY } from '../../dist/credential-check.js';

const accepted = '<search><totalCount>1</totalCount><totalResults><dataList><data><conts_id>1</conts_id><ttl>확인용 자료</ttl></data></dataList></totalResults></search>';
export const isControl = url => url.searchParams.get('kwd') === CONTROL_QUERY && url.searchParams.get('pageSize') === '1';
/** An upstream whose key works: it finds the control material, and `fetch` still sees every caller request. */
export const withWorkingKey = fetch => async (url, init) => isControl(url) ? new Response(accepted) : fetch(url, init);
