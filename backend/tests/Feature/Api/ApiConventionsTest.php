<?php

namespace Tests\Feature\Api;

use App\Exceptions\BusinessRuleException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/** The error envelope, JSON-only responses and CORS behave the way the React app expects. */
class ApiConventionsTest extends TestCase
{
    use RefreshDatabase;

    public function test_unknown_endpoint_returns_the_standard_404_envelope(): void
    {
        $this->get('/api/v1/does-not-exist') // no Accept header: still JSON
            ->assertStatus(404)
            ->assertExactJson(['message' => 'The requested resource was not found.', 'code' => 'not_found']);
    }

    public function test_wrong_method_returns_405_envelope(): void
    {
        $this->deleteJson('/api/v1/health')->assertStatus(405)->assertJsonPath('code', 'method_not_allowed');
    }

    public function test_business_rule_errors_carry_the_rule_id(): void
    {
        Route::middleware('api')->get('/api/v1/_test/rule', fn () => throw new BusinessRuleException('BR-POL-03', 'A policy cannot move from Lapsed to Pending.'));

        $this->getJson('/api/v1/_test/rule')
            ->assertStatus(409)
            ->assertExactJson(['message' => 'A policy cannot move from Lapsed to Pending.', 'code' => 'rule_violation', 'rule' => 'BR-POL-03']);
    }

    public function test_unexpected_errors_do_not_leak_details_when_debug_is_off(): void
    {
        config(['app.debug' => false]);
        Route::middleware('api')->get('/api/v1/_test/boom', fn () => throw new \RuntimeException('SQLSTATE secret details'));

        $response = $this->getJson('/api/v1/_test/boom')->assertStatus(500)->assertJsonPath('code', 'server_error');
        $this->assertStringNotContainsString('SQLSTATE', $response->getContent());
    }

    public function test_cors_allows_the_react_app_with_credentials(): void
    {
        $this->withHeaders([
            'Origin' => 'http://localhost:5173',
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'content-type,x-xsrf-token',
        ])->options('/api/v1/auth/login')
            ->assertHeader('Access-Control-Allow-Origin', 'http://localhost:5173')
            ->assertHeader('Access-Control-Allow-Credentials', 'true');
    }

    public function test_cors_does_not_allow_other_websites(): void
    {
        $response = $this->withHeaders([
            'Origin' => 'https://evil.example',
            'Access-Control-Request-Method' => 'POST',
        ])->options('/api/v1/auth/login');

        $this->assertNotSame('https://evil.example', $response->headers->get('Access-Control-Allow-Origin'));
        $this->assertNotSame('*', $response->headers->get('Access-Control-Allow-Origin'));
    }

    public function test_csrf_cookie_endpoint_exists_for_the_spa(): void
    {
        $this->withHeaders(['Origin' => 'http://localhost:5173', 'Referer' => 'http://localhost:5173/'])
            ->get('/sanctum/csrf-cookie')
            ->assertNoContent()
            ->assertCookie('XSRF-TOKEN');
    }
}
